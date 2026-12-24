// Codex's sessions, which it calls threads: the app server keeps them, and is asked for everything about them.
import { createLogger } from '@apackdev/sdk/logger';
import type { SessionAt, SessionInput, SessionLeft, SessionSummary, SessionTranscript, TurnSink } from '../../provider.ts';
import type { SessionCut } from '../../types.ts';
import { connect, type AppServer, type OpenThread } from './app-server.ts';
import type { CodexThread, ThreadOpened, ThreadOptions } from './protocol.ts';
import type { CodexSettings } from './settings.ts';

const logger = createLogger('codex');

/** Where threads are started that are a person's: in the terminal, an editor, or an app like this one */
const SOURCES = ['cli', 'vscode', 'appServer'];
/** The most the app server lists at once */
const PAGE = 100;
const TITLE_LENGTH = 80;

export interface RunningThread extends Pick<OpenThread, 'model' | 'effort'> {
  id: string;
  /** It knows nothing of what was said before */
  isNew: boolean;
}

/** The session's thread, open on its settings, or a new one where it has none or Codex can't go on with it */
export async function openThread(server: AppServer, session: SessionInput, sink: Pick<TurnSink, 'startsOver'>): Promise<RunningThread> {
  if (session.ref === undefined) return startThread(server, session);
  try {
    return await reopenThread(server, { ...session, ref: session.ref });
  } catch (error) {
    const { message } = error as Error;
    logger.warn('a Codex session could not be gone on with, so a new one is started', { session: session.ref, error: message });
    const thread = await startThread(server, session);
    sink.startsOver(GONE.test(message) ? undefined : message);
    return thread;
  }
}

async function startThread(server: AppServer, session: SessionInput): Promise<RunningThread> {
  const options = optionsOf(session);
  return opened(server, options, await server.request('thread/start', { ...options, cwd: session.cwd }), true);
}

/** The session's thread, open on its settings. Rejects where Codex no longer has it */
export async function reopenThread(server: AppServer, session: SessionAt): Promise<RunningThread> {
  const options = optionsOf(session);
  const open = server.open.get(session.ref);
  if (open?.openedOn === openedOn(options)) return { id: session.ref, model: open.model, effort: open.effort, isNew: false };
  // A thread that is open keeps what it was opened with, so what has changed since is given to a copy, which goes on
  // in its place
  const answer = open
    ? await server.request('thread/fork', { ...options, threadId: session.ref, cwd: session.cwd })
    : await server.request('thread/resume', { ...options, threadId: session.ref });
  return opened(server, options, answer, false);
}

export async function forkThread(session: SessionAt, cut: SessionCut): Promise<SessionLeft | undefined> {
  const server = await connect();
  const options = optionsOf(session);
  try {
    const answer = await server.request('thread/fork', { ...options, threadId: session.ref, cwd: session.cwd });
    return await dropTurns(server, opened(server, options, answer, false).id, cut);
  } catch (error) {
    return noneWhereGone(error);
  }
}

export async function rollBackThread(session: SessionAt, cut: SessionCut): Promise<SessionLeft | undefined> {
  const server = await connect();
  try {
    // It drops them from a thread it has open
    return await dropTurns(server, (await reopenThread(server, session)).id, cut);
  } catch (error) {
    return noneWhereGone(error);
  }
}

export async function listThreads({ cwd, limit }: { cwd?: string; limit: number }): Promise<SessionSummary[]> {
  const server = await connect();
  const threads: CodexThread[] = [];
  let cursor: string | undefined;
  do {
    const page = await server.request('thread/list', {
      limit: Math.min(PAGE, limit - threads.length),
      sortKey: 'updated_at',
      sortDirection: 'desc',
      sourceKinds: SOURCES,
      archived: false,
      ...(cwd !== undefined && { cwd }),
      ...(cursor && { cursor }),
    });
    threads.push(...page.data);
    cursor = page.data.length > 0 ? (page.nextCursor ?? undefined) : undefined;
  } while (cursor && threads.length < limit);
  return threads.slice(0, limit).map(summaryOf);
}

export async function readThread(ref: string): Promise<SessionTranscript | undefined> {
  const server = await connect();
  let thread: CodexThread;
  try {
    ({ thread } = await server.request('thread/read', { threadId: ref, includeTurns: true }));
  } catch (error) {
    return noneWhereGone(error);
  }
  const turns = (thread.turns ?? []).map(({ id, startedAt, items = [] }) => ({
    ref: id,
    user: textsOf(items.flatMap(({ type, content = [] }) => (type === 'userMessage' ? content : []))).join('\n'),
    reply: textsOf(items.filter(({ type }) => type === 'agentMessage' || type === 'plan')).join('\n\n'),
    ...(startedAt && { at: startedAt * 1000 }),
  }));
  return { ...summaryOf(thread), turns: turns.filter(({ user, reply }) => user || reply) };
}

export async function renameThread(ref: string, title: string): Promise<void> {
  const server = await connect();
  await server.request('thread/name/set', { threadId: ref, name: title });
}

// ─── What it says of them ────────────────────────────────────────────────────

function optionsOf({ settings, instructions }: SessionInput): ThreadOptions {
  const { model, sandbox, approvals, webSearch } = settings() as unknown as CodexSettings;
  return {
    ...(model && { model }),
    sandbox,
    approvalsReviewer: approvals,
    config: { web_search: webSearch },
    ...(instructions && { developerInstructions: instructions }),
  };
}

/** What of its options a thread takes only as it is opened. The rest is a turn's too, and goes with each */
const openedOn = ({ config, developerInstructions }: ThreadOptions) => JSON.stringify([config, developerInstructions]);

function opened(server: AppServer, options: ThreadOptions, answer: ThreadOpened, isNew: boolean): RunningThread {
  const { id } = answer.thread;
  const runs = { model: answer.model, effort: answer.reasoningEffort };
  server.open.set(id, { openedOn: openedOn(options), ...runs });
  return { id, ...runs, isNew };
}

/** Drops the last turns of an open thread. Nothing where that leaves it with none, or with a summary of what is dropped */
async function dropTurns(server: AppServer, threadId: string, { kept, dropped }: SessionCut): Promise<SessionLeft | undefined> {
  // One of the app's turns may be several of Codex's: a plan, what was changed of it, and doing it
  const ids = new Set(dropped.flatMap((ref) => ref.split(',')));
  if (ids.size === 0) return { ref: threadId, kept };
  const { thread } = await server.request('thread/read', { threadId, includeTurns: true });
  const turns = thread.turns ?? [];
  const named = turns.findIndex(({ id }) => ids.has(id));
  // A thread from before Codex kept the names of turns has other ones each time it is read
  const first = named < 0 ? turns.length - ids.size : named;
  const isCompacted = turns.slice(first).some(({ items = [] }) => items.some(({ type }) => type === 'contextCompaction'));
  if (first <= 0 || isCompacted) return undefined;
  await server.request('thread/rollback', { threadId, numTurns: turns.length - first });
  return { ref: threadId, kept };
}

/** What it says of a thread it does not have */
const GONE = /not found|no rollout found|not loaded|invalid thread id/i;

function noneWhereGone(error: unknown): undefined {
  if (!GONE.test((error as Error).message)) throw error;
}

function summaryOf({ id, name, preview, cwd, updatedAt }: CodexThread): SessionSummary {
  const text = (name || preview || '').replace(/\s+/g, ' ').trim();
  const title = text.length > TITLE_LENGTH ? `${text.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : text;
  return { ref: id, title: title || `Session ${id.slice(0, 8)}`, cwd, ...(updatedAt && { updatedAt: updatedAt * 1000 }) };
}

const textsOf = (parts: Array<{ text?: string }>) => parts.flatMap(({ text }) => (text ? [text] : []));
