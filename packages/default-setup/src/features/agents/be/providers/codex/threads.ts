// Codex's sessions, which it calls threads: the app server keeps them, and is asked for everything about them.
import { createLogger } from '@apackdev/sdk/events';
import type { SessionAt, SessionInput, SessionLeft, SessionSummary, SessionTranscript, TurnSink } from '../../provider.ts';
import { nameFrom } from '../../session-name.ts';
import type { SessionCut } from '../../types.ts';
import { connect, type AppServer, type OpenThread } from './app-server.ts';
import { trustFor } from './named.ts';
import type { CodexThread, ThreadOpened, ThreadOptions } from './protocol.ts';
import type { CodexSettings } from './settings.ts';

const logger = createLogger('codex');

/** Where threads are started that are a person's: in the terminal, an editor, or an app like this one */
const SOURCES = ['cli', 'vscode', 'appServer'];
/** The most the app server lists at once */
const PAGE = 100;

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
  const opening = await openingOf(server, session);
  return opened(server, opening, await server.request('thread/start', { ...opening.options, cwd: session.cwd }), true);
}

/** The session's thread, open on its settings. Rejects where Codex no longer has it */
export async function reopenThread(server: AppServer, session: SessionAt): Promise<RunningThread> {
  const opening = await openingOf(server, session);
  const open = server.open.get(session.ref);
  if (open?.openedOn === opening.openedOn) return { id: session.ref, model: open.model, effort: open.effort, isNew: false };
  // A thread that is open keeps what it was opened with, so what has changed since is given to a copy, which goes on
  // in its place
  if (open) return copyThread(server, session, opening);
  const answer = await server.request('thread/resume', { ...opening.options, threadId: session.ref, excludeTurns: true });
  return opened(server, opening, answer, false);
}

/** A copy of the session's thread, opened so, which ends with the turn called `lastTurnId` where that is given */
async function copyThread(
  server: AppServer,
  { ref: threadId, cwd }: SessionAt,
  opening: Opening,
  lastTurnId?: string,
): Promise<RunningThread> {
  const upTo = lastTurnId !== undefined && { lastTurnId };
  const answer = await server.request('thread/fork', { ...opening.options, threadId, cwd, excludeTurns: true, ...upTo });
  const copy = opened(server, opening, answer, false);
  server.usage.copied(copy.id, lastTurnId ?? threadId);
  return copy;
}

/**
 * A copy of the session's thread that ends before the first turn that goes, and has all of it where none does: so with what was
 * said in it elsewhere until then, as in a terminal. Codex copies what it wrote down as the thread went on, so one that ends
 * before the thread was shortened has all that was said by then, and nothing of the summary
 */
export async function forkThread(session: SessionAt, cut: SessionCut): Promise<SessionLeft | undefined> {
  const drops = cut.dropped.length > 0;
  if (drops && cut.kept.length === 0) return undefined;
  const server = await connect();
  try {
    const last = drops ? await lastOf(server, session.ref, cut) : undefined;
    const { id } = await copyThread(server, session, await openingOf(server, session), last);
    return { ref: id, kept: cut.kept };
  } catch (error) {
    return noneWhereGone(error);
  }
}

/** The turn that a thread ends with once it is cut */
async function lastOf(server: AppServer, threadId: string, { kept, dropped }: SessionCut): Promise<string | undefined> {
  // One of the app's turns may be several of Codex's: a plan, what was changed of it, and doing it
  const namesOf = (turns: string[]) => turns.flatMap((turn) => turn.split(','));
  const [last, goes] = [namesOf(kept).at(-1)!, namesOf(dropped)];
  const { thread } = await server.request('thread/read', { threadId, includeTurns: true });
  const turns = (thread.turns ?? []).map(({ id }) => id);
  return turns[Math.max(turns.indexOf(last), turns.findIndex((id) => goes.includes(id)) - 1)] ?? last;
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

interface Opening {
  options: ThreadOptions;
  /**
   * What a thread takes only as it is opened, of its options and of what the files of a repository hold. The rest is a turn's too,
   * and goes with each
   */
  openedOn: string;
}

async function openingOf(server: AppServer, session: SessionInput): Promise<Opening> {
  const { settings, instructions } = session;
  const { projects, approvalPolicy, files } = await trustFor(server, session);
  const { model, sandbox, approvals, webSearch } = settings() as unknown as CodexSettings;
  const options = {
    ...(model && { model }),
    sandbox,
    ...(approvalPolicy !== undefined && { approvalPolicy }),
    approvalsReviewer: approvals,
    config: { web_search: webSearch, ...(projects && { projects }) },
    ...(instructions && { developerInstructions: instructions }),
  };
  return { options, openedOn: JSON.stringify([options.config, instructions, files]) };
}

function opened(server: AppServer, { openedOn }: Opening, answer: ThreadOpened, isNew: boolean): RunningThread {
  const { id } = answer.thread;
  const runs = { model: answer.model, effort: answer.reasoningEffort };
  server.open.set(id, { openedOn, ...runs });
  return { id, ...runs, isNew };
}

/** What it says of a thread it does not have */
const GONE = /not found|no rollout found|not loaded|invalid thread id/i;

function noneWhereGone(error: unknown): undefined {
  if (!GONE.test((error as Error).message)) throw error;
}

function summaryOf({ id, name, preview, cwd, updatedAt }: CodexThread): SessionSummary {
  const title = name || nameFrom(preview ?? '') || `Session ${id.slice(0, 8)}`;
  return { ref: id, title, cwd, ...(updatedAt && { updatedAt: updatedAt * 1000 }) };
}

const textsOf = (parts: Array<{ text?: string }>) => parts.flatMap(({ text }) => (text ? [text] : []));
