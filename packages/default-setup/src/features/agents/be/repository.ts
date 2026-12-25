// The agents feature's rows: a thread's sessions and its turns, read and written. What they mean is the runner's.
import { untypedWrite, type BaseEntity } from '@apackdev/sdk/ears';
import { create, query, write } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { AgentSession, Turn } from '../entities.ts';

/** What a change writes: a field given as `undefined` is cleared, and one that is not given is left as it is */
type Change<Row extends BaseEntity, Fixed extends keyof Row = never> = Partial<Omit<Row, keyof BaseEntity | Fixed>>;
export type SessionChange = Change<AgentSession, 'thread' | 'provider'>;
export type TurnChange = Change<Turn, 'thread' | 'session' | 'index'>;

export const sessionById = (id: IdOf): AgentSession | undefined => query.ids(id).ofType('AgentSession').pickOne() ?? undefined;

export const findSession = (thread: IdOf, provider: string): AgentSession | undefined =>
  query('AgentSession').where('thread', thread).where('provider', provider).pickOne() ?? undefined;

export const sessionsOf = (thread: IdOf): AgentSession[] => query('AgentSession').where('thread', thread).pickAll();

/** Keeps a new session. Its thread is tagged with the agent's id, by which a list of threads can be narrowed down */
export function addSession(session: SessionChange & Pick<AgentSession, 'thread' | 'provider'>): IdOf {
  const { thread, provider } = session;
  const tags = query.ids(thread).ofType('Thread').pickOne(['tags'])?.tags ?? [];
  if (!tags.includes(provider)) write(thread).set('tags', [...tags, provider]);
  return create('AgentSession', { settings: {}, ...session }).id();
}

export const changeSession = (id: IdOf, change: SessionChange): void => applyChange(id, change);

/** The agent that was talked to last, in whichever thread */
export const lastAgent = (): string | undefined =>
  query('Thread').has('agent').orderBy('lastMessageTimestamp', 'desc').pickOne(['agent'])?.agent;

export const turnById = (id: IdOf): Turn | undefined => query.ids(id).ofType('Turn').pickOne() ?? undefined;

/** A thread's turns in the order they were asked for */
export const turnsOf = (thread: IdOf): Turn[] => query('Turn').where('thread', thread).orderBy('index').pickAll();

/** The turn under way in a thread, or the last there was; not one that waits for it to be over */
export function latestTurnOf(thread: IdOf): Turn | undefined {
  const latest = query.ids(thread).ofType('Thread').pickOne(['turn'])?.turn;
  return latest && turnById(latest);
}

/** How far each of these turns is */
export function statesOfTurns(ids: readonly IdOf[]): Map<IdOf, Pick<Turn, 'state' | 'endedAt'>> {
  if (ids.length === 0) return new Map();
  const turns = query
    .ids([...ids])
    .ofType('Turn')
    .pick(['state', 'endedAt'] as const);
  return new Map(turns.map((turn) => [turn.id, turn]));
}

/** The turns that wait for a thread to be free, in the order they are taken */
export const queuedTurnsOf = (thread: IdOf): Turn[] =>
  query('Turn').where('state', 'queued').where('thread', thread).orderBy('index').pickAll();

export const turnsIn = (state: Turn['state']): Turn[] => query('Turn').where('state', state).pickAll();

/** The turns of every thread that began at a moment or after it, in the order their rows were made */
export const turnsSince = (since: number): Turn[] =>
  query('Turn')
    .where('startedAt', (at) => typeof at === 'number' && at >= since)
    .orderBy('createdAt')
    .pickAll();

export function addTurn(turn: Omit<Turn, keyof BaseEntity | 'index'>): IdOf {
  const last = query('Turn').where('thread', turn.thread).orderBy('index', 'desc').pickOne(['index']);
  return create('Turn', { ...turn, index: (last?.index ?? -1) + 1 }).id();
}

export const changeTurn = (id: IdOf, change: TurnChange): void => applyChange(id, change);

export function removeTurns(ids: readonly IdOf[]): void {
  for (const id of ids) write(id).destroy();
}

/** The rows of a thread that is being deleted */
export function removeThreadRows(thread: IdOf): void {
  removeTurns(turnsOf(thread).map(({ id }) => id));
  for (const { id } of sessionsOf(thread)) write(id).destroy();
}

function applyChange(id: IdOf, change: object): void {
  const row = untypedWrite(id);
  for (const [field, value] of Object.entries(change)) {
    if (value === undefined) row.delete(field);
    else row.set(field, value);
  }
}
