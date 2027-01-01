// A chat with an agent as the app has it: what is said in it, its turns and what they ask, with a fake taking them.
import { onTestFinished, vi } from 'vitest';
import { settles, testRootEvents } from '@apackdev/sdk/testing';
import { changeSettings, choose, send, type Choice, type SendArgs } from '#features/agents/be/agents.ts';
import { answer } from '#features/agents/be/answers.ts';
import { stop } from '#features/agents/be/messages.ts';
import type { AgentProvider, TurnSink } from '#features/agents/be/provider.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { addSession, findSession, latestTurnOf, turnsOf } from '#features/agents/be/repository.ts';
import { findOpenRequest, type AskedOfUser } from '#features/agents/be/requests.ts';
import { isHeld } from '#features/agents/be/turn.ts';
import type { RequestAnswer } from '#features/agents/be/types.ts';
import type { Turn } from '#features/agents/entities.ts';
import { onInit, onShutdown } from '#features/hooks.ts';
import type { ToolActivityEntry } from '#features/threads/be/types.ts';
import { transact, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, threadQueries } from '#features/threads/be/repository/index.ts';
import { allGone, type AgentsAtWork } from './agents-at-work.ts';

export interface Agent {
  provider: AgentProvider;
  /** The settings with which it asks nothing, and those with which it asks before it changes a file */
  free: Record<string, unknown>;
  strict: Record<string, unknown>;
  /** What it says where the model refuses what it is asked, and says `why` */
  refusal: (why: string) => string;
}

/** Every agent the app has: what each of them has to do is asked of all of them */
export const AGENTS: Agent[] = [
  {
    provider: claudeCode,
    free: { permissionMode: 'bypassPermissions' },
    strict: { permissionMode: 'default' },
    refusal: (why) => `API Error: 400 ${why}`,
  },
  { provider: codexAgent, free: { sandbox: 'danger-full-access' }, strict: { sandbox: 'read-only' }, refusal: (why) => why },
];

/** What a command refuses with, as an error that says its kind */
export const scope = {
  refuse: (kind: string, message: string, detail?: unknown) => Object.assign(new Error(message), { kind, detail }),
  signal: new AbortController().signal,
  progress: () => {},
};

export type Chat = ReturnType<typeof chatWith>;

/** A thread that talks to an agent, which works in the spec's folder */
export function chatWith(work: AgentsAtWork, provider: AgentProvider, settings: Record<string, unknown> = {}) {
  const thread = transact(() => {
    const { id } = threadCommands.create({ topic: 'A chat', instructions: '' });
    update(id, { agent: provider.id });
    addSession({ thread: id, provider: provider.id, cwd: work.folder, settings });
    return id;
  });
  return inThread(thread, provider);
}

/** A thread there is, as its user has it */
export function inThread(thread: IdOf, { id: agent }: AgentProvider) {
  return {
    thread,
    say: (text: string, over: Partial<SendArgs> = {}) => send({ threadId: thread, agent, text, ...over }, { ...scope, client: 'window-1' }),
    stop: () => stop({ threadId: thread }),
    set: (change: Record<string, unknown>) => changeSettings({ threadId: thread, agent, change }, scope),
    choose: (choice: Choice) => choose({ threadId: thread, agent, ...choice }, scope),
    /** Puts the agent in one of its modes, by its id */
    work: (mode: string) => choose({ threadId: thread, agent, mode }, scope),
    session: () => findSession(thread, agent)!,
    turns: () => turnsOf(thread),
    shown: () => shownIn(thread),
    asked: () => askedIn(thread),
    quiet: () => quietIn(thread),
  };
}

/** Waits for a thread to have nothing under way, and answers its last turn */
export async function quietIn(thread: IdOf): Promise<Turn> {
  await settles(() => {
    if (isHeld(thread)) throw new Error(`Something is under way in the thread: ${shownIn(thread).join(' | ')}`);
  });
  return latestTurnOf(thread)!;
}

/** The first thing that waits for the user in a thread, once something does. Fails where the thread has nothing under way any more */
export async function askedIn(thread: IdOf): Promise<AskedOfUser> {
  const shown = () => shownIn(thread).join(' | ');
  const asked = await settles(() => {
    const [open] = latestTurnOf(thread)?.requests ?? [];
    const found = open && findOpenRequest(open.messageId, open.blockId);
    if (!found && isHeld(thread)) throw new Error(`Nothing is asked in the thread yet: ${shown()}`);
    return found;
  });
  if (!asked) throw new Error(`Nothing was asked in the thread: ${shown()}`);
  return asked;
}

export const reply = ({ open: { messageId, blockId } }: AskedOfUser, response: RequestAnswer) =>
  answer({ messageId, blockId, response }, scope);

/** Allows what is asked, or does not */
export function permit(asked: AskedOfUser, allows = true) {
  if (asked.request.kind !== 'permission') throw new Error(`It asks for ${asked.request.kind}`);
  return reply(asked, { kind: 'permission', choice: asked.request.choices.find((each) => each.allows === allows)!.id });
}

/** What a thread shows, each message in a line: whose it is, how its tools went, and its text */
export function shownIn(thread: IdOf): string[] {
  return threadQueries.messages(thread).map((message) => {
    const { sender, text, status, asideText, blocks = [] } = message;
    if (blocks.some(({ type }) => type === 'request')) return `asked: ${asideText ?? text}`;
    const tools = blocks.flatMap(({ type, props }) =>
      type === 'tool-activity' ? (props.entries as ToolActivityEntry[]).map((entry) => entry.status) : [],
    );
    const marks = [...(status ? [`(${status})`] : []), ...(tools.length > 0 ? [`[${tools.join(', ')}]`] : [])];
    return [`${sender}:`, ...marks, text].join(' ').trimEnd();
  });
}

/** Closes the app and opens it again, as far as its agents can tell: no process of theirs is left by then */
export async function restartApp({ agents }: AgentsAtWork): Promise<void> {
  onShutdown();
  await allGone(agents);
  onInit();
}

/** Has something an agent does take until it is let go on */
export function slowly(provider: AgentProvider, what: 'fork' | 'start' | 'namedIn'): () => void {
  const { promise, resolve } = Promise.withResolvers<void>();
  const original = provider[what] as (...args: unknown[]) => Promise<never>;
  const spy = vi.spyOn(provider, what).mockImplementation(async (...args: unknown[]) => {
    await promise;
    return original(...args);
  });
  onTestFinished(() => {
    resolve();
    spy.mockRestore();
  });
  return resolve;
}

/** Has an agent say what it calls the turns it takes from here on, or what they run on, only once it is let */
export function saysLate(provider: AgentProvider, what: 'turn' | 'runsOn'): { release: () => void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  const { start } = provider;
  const spy = vi.spyOn(provider, 'start').mockImplementation((turn, sink) => {
    const late: Pick<TurnSink, typeof what> = {
      turn: (ref) => void promise.then(() => sink.turn(ref)),
      runsOn: (on) => void promise.then(() => sink.runsOn(on)),
    };
    return start(turn, { ...sink, [what]: late[what] });
  });
  onTestFinished(() => {
    resolve();
    spy.mockRestore();
  });
  return { release: resolve };
}

/** Has an agent read of what its turn is set to only once it is let, which is over when the app has done what comes of that */
export function readsLate(provider: AgentProvider): () => Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  const read: Array<Promise<void>> = [];
  const { start } = provider;
  const spy = vi.spyOn(provider, 'start').mockImplementation(async (...args) => {
    const running = await start(...args);
    const retune = () => {
      const late = promise.then(() => running.retune());
      read.push(late);
      return late;
    };
    return { ...running, retune };
  });
  onTestFinished(() => {
    resolve();
    spy.mockRestore();
  });
  return async () => {
    resolve();
    await Promise.allSettled(read);
    await new Promise((done) => setImmediate(done));
  };
}

/** Has an agent leave nothing of a session that is cut: it fails with `why`, or has nothing of what is kept */
export function failing(provider: AgentProvider, why?: string): void {
  const spy = vi.spyOn(provider, 'fork');
  if (why) spy.mockRejectedValue(new Error(why));
  else spy.mockResolvedValue(undefined);
  onTestFinished(() => void spy.mockRestore());
}

/** The events of a type that features are told while `during` runs */
export async function toldWhile<Told = unknown>(type: string, during: () => unknown): Promise<Told[]> {
  const told: Told[] = [];
  const stopListening = testRootEvents.onSystemSend(({ event }) => {
    if (event.type === type) told.push(event as Told);
  });
  await during();
  stopListening();
  return told;
}

export const toldToFlows = (during: () => unknown) => toldWhile<{ name: string; payload: Record<string, unknown> }>('FLOW_EVENT', during);
