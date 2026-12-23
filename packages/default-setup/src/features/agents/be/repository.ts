// The agents feature's rows: a thread's sessions and its turns, read and written. What they mean is the runner's.
import { untypedWrite } from '@apackdev/sdk/ears';
import { type BaseEntity, create, EARS, query, write } from '#generated/ears.ts';
import type { AgentSession, Turn } from './types.ts';

/** What a change writes: a field given as `undefined` is cleared, and one that is not given is left as it is */
type Change<Row extends BaseEntity, Fixed extends keyof Row = never> = Partial<Omit<Row, keyof BaseEntity | Fixed>>;
export type SessionChange = Change<AgentSession, 'thread' | 'provider'>;
export type TurnChange = Change<Turn, 'thread' | 'session' | 'index'>;

export const sessionById = (id: EARS.EntityId): AgentSession | undefined =>
  query.ids(id).ofType(EARS.Entity.AgentSession).pickOne() ?? undefined;

export const findSession = (thread: EARS.EntityId, provider: string): AgentSession | undefined =>
  query(EARS.Entity.AgentSession).where('thread', thread).where('provider', provider).pickOne() ?? undefined;

export const sessionsOf = (thread: EARS.EntityId): AgentSession[] => query(EARS.Entity.AgentSession).where('thread', thread).pickAll();

export function addSession(session: SessionChange & Pick<AgentSession, 'thread' | 'provider'>): EARS.EntityId {
  return create(EARS.Entity.AgentSession, { settings: {}, ...session }).id();
}

export const changeSession = (id: EARS.EntityId, change: SessionChange): void => applyChange(id, change);

/** The agent that was talked to last, in whichever thread */
export const lastAgent = (): string | undefined =>
  query(EARS.Entity.Thread).has('agent').orderBy('lastMessageTimestamp', 'desc').pickOne(['agent'])?.agent;

export const turnById = (id: EARS.EntityId): Turn | undefined => query.ids(id).ofType(EARS.Entity.Turn).pickOne() ?? undefined;

/** A thread's turns in the order they were asked for */
export const turnsOf = (thread: EARS.EntityId): Turn[] => query(EARS.Entity.Turn).where('thread', thread).orderBy('index').pickAll();

/** The turn under way in a thread, or the last there was; not one that waits for it to be over */
export function latestTurnOf(thread: EARS.EntityId): Turn | undefined {
  const latest = query.ids(thread).ofType(EARS.Entity.Thread).pickOne(['turn'])?.turn;
  return latest && turnById(latest);
}

/** How each of some threads stands: its turn under way, or the last there was. One that had none is not in it */
export function stateOfThreads(threads: readonly EARS.EntityId[]): Map<EARS.EntityId, Pick<Turn, 'state' | 'endedAt'>> {
  const latest = query
    .ids([...threads])
    .ofType(EARS.Entity.Thread)
    .has('turn')
    .pick(['turn'] as const);
  const turns = query
    .ids(latest.map(({ turn }) => turn!))
    .ofType(EARS.Entity.Turn)
    .pick(['thread', 'state', 'endedAt'] as const);
  return new Map(turns.map(({ thread, state, endedAt }) => [thread, { state, endedAt }]));
}

/** The turns that wait for a thread to be free, in the order they are taken */
export const queuedTurnsOf = (thread: EARS.EntityId): Turn[] =>
  query(EARS.Entity.Turn).where('state', 'queued').where('thread', thread).orderBy('index').pickAll();

export const turnsIn = (state: Turn['state']): Turn[] => query(EARS.Entity.Turn).where('state', state).pickAll();

/** The turns of every thread that began at a moment or after it, in the order their rows were made */
export const turnsSince = (since: number): Turn[] =>
  query(EARS.Entity.Turn)
    .where('startedAt', (at) => typeof at === 'number' && at >= since)
    .orderBy('createdAt')
    .pickAll();

export function addTurn(turn: Omit<Turn, keyof BaseEntity | 'index'>): EARS.EntityId {
  const last = query(EARS.Entity.Turn).where('thread', turn.thread).orderBy('index', 'desc').pickOne(['index']);
  return create(EARS.Entity.Turn, { ...turn, index: (last?.index ?? -1) + 1 }).id();
}

export const changeTurn = (id: EARS.EntityId, change: TurnChange): void => applyChange(id, change);

export function removeTurns(ids: readonly EARS.EntityId[]): void {
  for (const id of ids) write(id).destroy();
}

/** The rows of a thread that is being deleted */
export function removeThreadRows(thread: EARS.EntityId): void {
  removeTurns(turnsOf(thread).map(({ id }) => id));
  for (const { id } of sessionsOf(thread)) write(id).destroy();
}

function applyChange(id: EARS.EntityId, change: object): void {
  const row = untypedWrite(id);
  for (const [field, value] of Object.entries(change)) {
    if (value === undefined) row.delete(field);
    else row.set(field, value);
  }
}
