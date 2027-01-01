// The agents feature's rows: a thread's sessions and its turns, read and written, and what each agent said of its models. What
// they mean is the runner's.
import type { BaseEntity } from '@apackdev/sdk/ears';
import { create, destroy, query, update } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { AgentModels, AgentSession, Turn } from '../entities.ts';

/** What a change writes: a field given as `undefined` is cleared, and one that is not given is left as it is */
type Change<Row extends BaseEntity, Fixed extends keyof Row = never> = Partial<Omit<Row, keyof BaseEntity | Fixed>>;
export type SessionChange = Change<AgentSession, 'thread' | 'provider' | 'former'>;
export type TurnChange = Change<Turn, 'thread' | 'session' | 'index'>;

export const sessionById = (id: IdOf): AgentSession | undefined => query.ids(id).ofType('AgentSession').first() ?? undefined;

export const findSession = (thread: IdOf, provider: string): AgentSession | undefined =>
  query.of('AgentSession').where('thread', thread).where('provider', provider).first() ?? undefined;

export const sessionsOf = (thread: IdOf): AgentSession[] => query.of('AgentSession').where('thread', thread).all();

/** Keeps a new session. Its thread is tagged with the agent's id, by which a list of threads can be narrowed down */
export function addSession(session: SessionChange & Pick<AgentSession, 'thread' | 'provider'>): IdOf {
  const { thread, provider } = session;
  const tags = query.ids(thread).ofType('Thread').first(['tags'])?.tags ?? [];
  if (!tags.includes(provider)) update(thread, { tags: [...tags, provider] });
  return create('AgentSession', { settings: {}, ...session });
}

export function changeSession(id: IdOf, change: SessionChange): void {
  const { ref, former = [] } = ('ref' in change && sessionById(id)) || {};
  const isLeft = ref !== undefined && ref !== change.ref;
  applyChange(id, { ...change, ...(isLeft && { former: [...new Set([...former, ref])] }) });
}

/** The agent that was talked to last, in whichever thread */
export const lastAgent = (): string | undefined =>
  query.of('Thread').where('agent', { isPresent: true }).orderBy('lastMessageTimestamp', 'desc').first(['agent'])?.agent;

/** What an agent said of its models in each folder it was asked in lately, the last one first */
export const modelsSaidBy = (provider: string): AgentModels[] =>
  query.of('AgentModels').where('provider', provider).orderBy('updatedAt', 'desc').all();

/** For how many folders that is kept. In one that it was asked in before those, it is asked again */
const FOLDERS_KEPT = 20;

/** Keeps what one says of them in a folder, in the place of what it said there before */
export function keepModels(models: Omit<AgentModels, keyof BaseEntity>): void {
  const before = modelsSaidBy(models.provider);
  const there = before.find(({ folder }) => folder === models.folder);
  if (there) return applyChange(there.id, models);
  create('AgentModels', models);
  for (const { id } of before.slice(FOLDERS_KEPT - 1)) destroy(id);
}

export const turnById = (id: IdOf): Turn | undefined => query.ids(id).ofType('Turn').first() ?? undefined;

/** A thread's turns in the order they were asked for */
export const turnsOf = (thread: IdOf): Turn[] => query.of('Turn').where('thread', thread).orderBy('index').all();

/** The turn under way in a thread, or the last there was; not one that waits for it to be over */
export function latestTurnOf(thread: IdOf): Turn | undefined {
  const latest = query.ids(thread).ofType('Thread').first(['turn'])?.turn;
  return latest && turnById(latest);
}

/** How far each of these turns is */
export function statesOfTurns(ids: readonly IdOf[]): Map<IdOf, Pick<Turn, 'state' | 'endedAt'>> {
  if (ids.length === 0) return new Map();
  const turns = query.ids(ids).ofType('Turn').all(['state', 'endedAt']);
  return new Map(turns.map((turn) => [turn.id, turn]));
}

/** The turns that wait for a thread to be free, in the order they are taken */
export const queuedTurnsOf = (thread: IdOf): Turn[] =>
  query.of('Turn').where('thread', thread).where('state', 'queued').orderBy('index').all();

export const turnsIn = (state: Turn['state']): Turn[] => query.of('Turn').where('state', state).all();

/** The turns under way that the app can't go on with once it was closed. One that waits for the user can, but for a secret */
export const turnsLostOnQuit = (): Turn[] => [
  ...turnsIn('running'),
  ...turnsIn('waiting').filter(({ requests }) => requests.some(({ kind }) => kind === 'input')),
];

/** The turns of every thread that began at a moment or after it, in the order their rows were made */
export const turnsSince = (since: number): Turn[] => query.of('Turn').where('startedAt', { gte: since }).all();

export function addTurn(turn: Omit<Turn, keyof BaseEntity | 'index'>): IdOf {
  const last = query.of('Turn').where('thread', turn.thread).orderBy('index', 'desc').first(['index']);
  return create('Turn', { ...turn, index: (last?.index ?? -1) + 1 });
}

export const changeTurn = (id: IdOf, change: TurnChange): void => applyChange(id, change);

export function removeTurns(ids: readonly IdOf[]): void {
  for (const id of ids) destroy(id);
}

/** The rows of a thread that is being deleted */
export function removeThreadRows(thread: IdOf): void {
  removeTurns(turnsOf(thread).map(({ id }) => id));
  for (const { id } of sessionsOf(thread)) destroy(id);
}

function applyChange(id: IdOf, change: object): void {
  update(id, Object.fromEntries(Object.entries(change).map(([field, value]) => [field, value ?? null])));
}
