// The sessions an agent has of its own, from the app or a terminal: which there are, and a thread that goes on with one.
import { query, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { modeOfNewThreads, settingsOfNewThreads } from './defaults.ts';
import type { AgentProvider, SessionSummary, SessionTranscript } from './provider.ts';
import { providerOf } from './providers/index.ts';
import { addSession, addTurn, changeSession, changeTurn, sessionById, turnsOf } from './repository.ts';
import { MODEL_SETTINGS } from './settings-schema.ts';
import type { AgentSession } from '../entities.ts';

/** The most that are looked through for one by its title */
const LOOKED_THROUGH = 200;

/** Which of an agent's sessions a thread goes on with, by what the agent calls each */
export function threadsBySession(agent: AgentProvider): Map<string, IdOf> {
  const rows = query.of('AgentSession').where('provider', agent.id).all(['ref', 'thread']);
  return new Map(rows.flatMap(({ ref, thread }) => (ref === undefined ? [] : [[agent.sessions.nameOf(ref), thread]])));
}

/** What an agent calls the sessions that its threads have, and those that they went on from in a copy */
export function sessionsOfThreads(agent: AgentProvider): Set<string> {
  const rows = query.of('AgentSession').where('provider', agent.id).all(['ref', 'former']);
  const refs = rows.flatMap(({ ref, former = [] }) => (ref === undefined ? former : [...former, ref]));
  return new Set(refs.map((ref) => agent.sessions.nameOf(ref)));
}

/** The session the user means by what the agent calls it, or by the start of its title among those of a folder */
export async function findNamed(agent: AgentProvider, named: string, cwd: string | undefined): Promise<SessionTranscript | undefined> {
  const wanted = named.toLowerCase();
  const here = await agent.sessions.list({ cwd, limit: LOOKED_THROUGH });
  const is = (matches: (session: SessionSummary) => boolean) => here.find(matches)?.ref;
  const ref =
    is(({ ref: each }) => each === named)
    ?? is(({ title }) => title.toLowerCase() === wanted)
    ?? is(({ title }) => title.toLowerCase().startsWith(wanted));
  // One of another folder goes by what the agent calls it alone
  return agent.sessions.read(ref ?? named);
}

/** Whether nothing was said in a thread yet, so that it can take up what was said elsewhere */
export const isUnused = (thread: IdOf): boolean => turnsOf(thread).length === 0;

/** Starts a thread that goes on with a session, in the unit of whoever calls it. Its agent is in the mode that new threads start in */
export function startThreadWith(agent: AgentProvider, session: SessionTranscript, topic: string, tags: string[] = []): IdOf {
  const { id: thread } = threadCommands.create({ topic, instructions: '', tags });
  update(thread, { agent: agent.id });
  const { settings } = modeOfNewThreads(agent);
  takeOver(addSession({ thread, provider: agent.id, settings: { ...settings } }), thread, session);
  // A list of the threads that were last used has it where it was
  update(thread, { lastVisitedTimestamp: session.turns.at(-1)?.at ?? session.updatedAt ?? Date.now() });
  return thread;
}

/** Has a thread that is unused hold what was said in a session, and go on with it. In the unit of whoever calls it */
export function takeOver(id: AgentSession['id'], thread: IdOf, { ref, cwd, updatedAt, turns }: SessionTranscript): void {
  const { provider, settings: all } = sessionById(id)!;
  // It goes on with the model that it has, but where another was chosen here than new threads start with
  const ofNewThreads = settingsOfNewThreads(providerOf(provider));
  const settings = Object.fromEntries(
    Object.entries(all).filter(([name, value]) => !(name in MODEL_SETTINGS) || value !== ofNewThreads[name]),
  );
  const unknown = { window: undefined, model: undefined, effort: undefined, fast: undefined };
  changeSession(id, { ref, cwd, settings, worktreeOf: undefined, cut: undefined, ...unknown });
  let last: IdOf | undefined;
  for (const { ref: name, user, reply, at = updatedAt ?? Date.now() } of turns) {
    // Its start is left out, for how long it took isn't known
    const turn = addTurn({ thread, session: id, state: 'done', requests: [], ref: name, endedAt: at });
    const add = (sender: 'user' | 'assistant', text: string) =>
      chatCommands.addMessage({ threadId: thread, text, sender, turn, timestamp: at }).id;
    changeTurn(turn, { message: user ? add('user', user) : undefined, reply: reply ? add('assistant', reply) : undefined });
    last = turn;
  }
  if (last) update(thread, { turn: last });
}
