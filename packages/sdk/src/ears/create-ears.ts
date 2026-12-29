// The app's data over an elmdb engine: rows with their times, codes and defaults, one link of a kind between two rows,
// a trash that says since when, and writes in units. elmdb has the store, the queries and the watches. What a pack
// declares of its rows (`RowRules`) reaches the database as its schema, and this as `rules`.
import { EarsError, isEarsError, isFatalHandleError, type BatchWriter, type EarsEngine } from '@elmdb/ears';
import { catalogOf } from './catalog.ts';
import { createCallCounting, type CallCounting } from './calls.ts';
import { createEmbeddings, type Embeddings } from './embeddings.ts';
import { createQuery, flatRow } from './query.ts';
import { newRowId, entityTypeOf } from './row-ids.ts';
import { EMBEDDED_BY, type DataRules, type RowRules } from './row-rules.ts';
import {
  RESERVED_FIELDS,
  type Catalog,
  type EARS,
  type Ears,
  type Edge,
  type RowIdentity,
  type WatchObserver,
  type WeightedLinkOptions,
  type WriteOptions,
} from './types.ts';
import { createWriteUnits, WriteOutsideUnitError } from './write-unit.ts';

type Id = EARS.EntityId;
type Fields = Record<string, unknown>;

/** What is known of an entity's rows, by its name */
export interface RowFacts {
  rulesOf(type: string): RowRules | undefined;
  /** What a new row starts with, in the fields that whoever creates it doesn't give */
  defaultsOf(type: string): Readonly<Fields> | undefined;
}

/** @internal What `rules` say of the rows, for data whose entities are all known, and none of which has defaults */
export const _factsOf = ({ entities }: DataRules): RowFacts => ({
  rulesOf: (type) => (Object.hasOwn(entities, type) ? entities[type] : undefined),
  defaultsOf: () => undefined,
});

export interface EarsOptions {
  engine: EarsEngine;
  rows: RowFacts;
  /** What rows are stamped by */
  clock?: { now(): number };
  /** Whether a write outside a unit is refused (`WriteOutsideUnitError`) */
  unitsOnly?: boolean;
  /** Freezes all that is read, so that code which changes a row to change the data throws. For tests */
  freeze?: boolean;
}

/** The app's data, with what only the app does with it */
export interface AppEars extends Ears {
  /** `afterCommit`, and `undone` when a unit that `committed` was asked in is undone instead */
  afterCommit(committed: () => void, undone?: () => void): void;
  /** `transact`, and with `runBeforeCommit: false`, which a unit inside another is refused, past what runs before each commit */
  transact<T>(fn: () => T, options?: UnitOptions): T;
  /**
   * `transact` for what has to run whatever became of the data: a step of a machine, a command. Once another process has
   * replaced all of the data and until the app takes that over (`admin.adoptReplacement`), no unit can be opened. What is run
   * meanwhile only reads, and each of its writes is refused, so it can still end what it was doing
   */
  transactOrRead<T>(fn: () => T): T;
  /** `transact`, which answers the number of its commit as well: `null` when nothing was written, or a unit is around it */
  commit<T>(fn: () => T, options?: UnitOptions): { value: T; sequence: number | null };
  /** The ids of the rows that `run` changes: a row's own fields, and either end of a link */
  changedBy(run: () => void): ReadonlySet<string>;
  /** Whether writes outside a unit are refused; answers whether they were */
  requireUnits(required: boolean): boolean;
  /** Throws `WriteInsideUnitError` inside a unit: for a write to somewhere else, which would stay when the unit is undone */
  assertNoUnit(operation: string): void;
  readonly embeddings: Embeddings;
  /** Counts what is asked of the database */
  readonly calls: CallCounting;
}

/** A database that is open: the engine over it, for whoever opened it, and the app's data in it */
export interface OpenEars {
  readonly engine: EarsEngine;
  readonly ears: AppEars;
}

export interface UnitOptions {
  runBeforeCommit?: boolean;
}

const SHORT_CODE_COUNTER = (prefix: string) => `shortCode:${prefix}`;

/** What a row may bring along when it is created, beside its fields */
const IDENTITY: ReadonlySet<string> = new Set(['id', 'shortCode', 'createdAt', 'updatedAt']);
const RESERVED: ReadonlySet<string> = new Set([...RESERVED_FIELDS, EMBEDDED_BY]);

const refused = (message: string) => new EarsError('INVALID_ARGUMENT', message);
/** `Date` as it is when it is asked, since a test puts another in its place after the data is open */
const SYSTEM_CLOCK = { now: () => Date.now() };
/** The code of what elmdb refuses once another process has replaced the data */
const REPLACED = 'DATA_REPLACED';

function frozen<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value) || ArrayBuffer.isView(value)) return value;
  for (const held of value instanceof Map ? [...value].flat() : Object.values(value)) frozen(held);
  return Object.freeze(value);
}

/** The codes of a read that the database itself failed, which may work a moment later: elmdb reads again for these */
const PASSING_READ_FAILURES: ReadonlySet<string> = new Set(['IO', 'INTERNAL', 'INDEX_NOT_READY']);

/** Whether two answers of a watch say the same. What isn't plain data never does, so it is heard rather than lost */
function sameAnswer(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((held, index) => sameAnswer(held, b[index]));
  if (a instanceof Map && b instanceof Map) return sameAnswer([...a], [...b]);
  if (a instanceof Set && b instanceof Set) return sameAnswer([...a], [...b]);
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  const isPlain = (value: object) => [Object.prototype, null].includes(Object.getPrototypeOf(value) as typeof Object.prototype | null);
  if (!isPlain(a) || !isPlain(b)) return false;
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length
    && names.every((name) => Object.hasOwn(b, name) && sameAnswer((a as Fields)[name], (b as Fields)[name]))
  );
}

/** @internal The app's data in the database of `engine` */
export function _createEars({ engine, rows, clock = SYSTEM_CLOCK, unitsOnly = false, freeze = false }: EarsOptions): AppEars {
  const units = createWriteUnits(unitsOnly);
  const { counting, recorder } = createCallCounting();
  const answer = freeze ? frozen : <T>(value: T): T => value;
  // Opened to be read alone, the engine goes on from what others have committed only when it is asked for the last commit
  const isReadOnly = engine.admin.readOnly;
  const read = <T>(ask: () => T): T =>
    recorder.call('read', () => {
      if (isReadOnly) engine.lastCommit();
      return ask();
    });

  /** Whether what runs now can only read (`transactOrRead`) */
  let readsOnly = false;
  const inUnit = <T>(run: () => T, options?: UnitOptions): { value: T; sequence: number | null } =>
    units.run(() => {
      if (readsOnly) return { value: run(), sequence: null };
      try {
        const { value, seq } = engine.transactWithReceipt(run as never, options);
        return { value: value as T, sequence: seq };
      } catch (error) {
        // What a hook before the commit threw reaches whoever wrote as it was thrown
        throw isEarsError(error) && error.code === 'HOOK_ABORTED' && error.cause instanceof Error ? error.cause : error;
      }
    });
  const commit: AppEars['commit'] = (fn, options) => recorder.call('unit', () => inUnit(fn, options));
  /** One write, in the unit that is open or in one of its own */
  const write = <T>(operation: string, run: () => T): T => {
    units.assertOpen(operation);
    if (readsOnly) throw new EarsError(REPLACED, `${operation}(): another process replaced the data, which the app has yet to take over`);
    return recorder.call('write', () => (units.isOpen() ? run() : inUnit(run).value));
  };

  const transactOrRead = <T>(run: () => T): T => {
    let hasBegun = false;
    try {
      return commit(() => {
        hasBegun = true;
        return run();
      }).value;
    } catch (error) {
      if (hasBegun || !isEarsError(error) || error.code !== REPLACED) throw error;
    }
    return units.run(() => {
      readsOnly = true;
      try {
        return engine.transact(run as never, { readOnly: true }) as T;
      } finally {
        readsOnly = false;
      }
    });
  };

  let changed: Set<string> | undefined;
  const notes = (...ids: readonly string[]) => {
    for (const id of ids) changed?.add(id);
  };
  /** The other ends of links that are about to go */
  const noteEndsOf = (id: Id, kind?: string, dir: 'out' | 'both' = 'out') => {
    if (!changed) return;
    for (const { sourceId, targetId } of engine.getEdges(id, { dir, ...(kind !== undefined && { relKind: kind }) }))
      notes(sourceId, targetId);
  };

  const trashedAt = (id: Id) => engine.getField(id, 'trashedAt');
  const exists = (id: Id) => engine.getField(id, 'createdAt') !== undefined;
  const mustExist = (id: Id, operation: string) => {
    if (!exists(id)) throw new EarsError('ENTITY_NOT_FOUND', `${operation}(${JSON.stringify(id)}): no row has this id`);
  };
  /** Writes to rows that may be in the trash, where elmdb takes no write: each is taken out for it, and put back */
  const amend = (ids: readonly Id[], change: (batch: BatchWriter) => void) => {
    notes(...ids);
    const trashed = ids.filter((id, index) => ids.indexOf(id) === index && trashedAt(id) !== undefined);
    engine.batch((batch) => {
      for (const id of trashed) batch.restore(id);
      change(batch);
      for (const id of trashed) batch.trash(id);
    });
  };

  /** What `changes` sets and what it clears: `null` clears a field, unless the field may hold it */
  const sorted = (type: string, changes: Readonly<Fields>): { set: Fields; cleared: string[] } => {
    const fields = rows.rulesOf(type)?.fields;
    const set: Fields = {};
    const cleared: string[] = [];
    for (const [name, value] of Object.entries(changes)) {
      if (value === undefined) continue;
      if (value === null && !fields?.[name]?.nullable) cleared.push(name);
      else set[name] = value;
    }
    return { set, cleared };
  };
  const refuseReserved = (operation: string, names: readonly string[], allowed?: ReadonlySet<string>) => {
    const reserved = names.find((name) => RESERVED.has(name) && !allowed?.has(name));
    if (reserved !== undefined) throw refused(`${operation}: "${reserved}" is written by the data itself`);
  };

  /** The code of a new row: the next number, or the one it brings, which the next then follows */
  const shortCodeOf = (type: string, brought: unknown): string | undefined => {
    const prefix = rows.rulesOf(type)?.shortCode;
    if (prefix === undefined) {
      if (brought === undefined) return undefined;
      throw refused(`create('${type}'): its rows have no short code, and one was given`);
    }
    const counter = SHORT_CODE_COUNTER(prefix);
    if (brought === undefined) return `${prefix}-${engine.nextCounter(counter)}`;
    const number = typeof brought === 'string' && brought.startsWith(`${prefix}-`) ? Number(brought.slice(prefix.length + 1)) : NaN;
    if (!Number.isSafeInteger(number) || number < 1 || brought !== `${prefix}-${number}`) {
      throw refused(`create('${type}'): ${JSON.stringify(brought)} is no short code of it, which is ${prefix}-<number>`);
    }
    if (number > engine.getCounter(counter)) engine.setCounter(counter, number);
    return brought;
  };

  /** The database takes a row that lacks a field, since stored rows may be older than the field: a write that leaves one out is refused here */
  const refuseMissing = (operation: string, type: string, isMissing: (field: string) => boolean) => {
    const missing = Object.entries(rows.rulesOf(type)?.fields ?? {}).flatMap(([name, rule]) =>
      !rule.optional && isMissing(name) ? [name] : [],
    );
    if (missing.length > 0)
      throw new EarsError('VALIDATION_FAILED', `${operation}: a row of it always has ${missing.map((name) => `"${name}"`).join(', ')}`);
  };

  const refuseOtherType = (operation: string, type: string, id: unknown) => {
    if (typeof id !== 'string' || entityTypeOf(id) !== type || id.length <= type.length + 1) {
      throw new EarsError(
        'TYPE_MISMATCH',
        `${operation}('${type}'): the id ${JSON.stringify(id)} isn't of it, which starts with "${type}-"`,
      );
    }
  };

  const insert = (type: string, brought: Fields & RowIdentity): Id => {
    const given = Object.keys(brought).filter((name) => brought[name] !== undefined);
    refuseReserved(`create('${type}')`, given, IDENTITY);
    const { id = newRowId(type, now()), shortCode, createdAt = now(), updatedAt = createdAt, ...fields } = brought;
    refuseOtherType('create', type, id);
    const started = Object.entries(rows.defaultsOf(type) ?? {}).filter(([name]) => fields[name] === undefined);
    const row = { ...Object.fromEntries(started), ...sorted(type, fields).set };
    refuseMissing(`create('${type}')`, type, (name) => row[name] === undefined);
    const code = shortCodeOf(type, shortCode);
    engine.create(type, { ...row, createdAt, updatedAt, ...(code !== undefined && { shortCode: code }) }, id);
    notes(id);
    return id;
  };

  const change = (operation: string, id: Id, changes: Readonly<Fields>, touch: boolean) => {
    const type = entityTypeOf(id);
    refuseReserved(operation, Object.keys(changes));
    const { set, cleared } = sorted(type, changes);
    refuseMissing(`${operation}(${JSON.stringify(id)})`, type, (name) => cleared.includes(name));
    if (Object.keys(set).length === 0 && cleared.length === 0) return mustExist(id, operation);
    // The database drops what a text was embedded as when the text changes: this says that the row waits for another
    const isRead = (name: string) => rows.rulesOf(type)?.embed?.from.includes(name);
    const unset = [...cleared, ...([...Object.keys(set), ...cleared].some(isRead) ? [EMBEDDED_BY] : [])];
    amend([id], (batch) => {
      batch.patch(id, { ...set, ...(touch && { updatedAt: now() }) });
      if (unset.length > 0) batch.unset(id, unset);
    });
  };

  const linkedAlready = (source: Id, kind: string, target: Id): Edge | undefined =>
    (engine.getEdges(source, { relKind: kind, targetId: target }) as unknown as Edge[])[0];

  function now(): number {
    return clock.now();
  }

  const ears: AppEars = {
    query: createQuery({ engine, rulesOf: rows.rulesOf, read, answer }),
    get: ((id: Id) =>
      read(() => {
        const held = engine.get(id);
        return held ? answer(flatRow(held)) : null;
      })) as Ears['get'],
    getField: ((id: Id, field: string) =>
      read(() => {
        if (field === 'id') return exists(id) ? id : undefined;
        if (field === 'entityType') return exists(id) ? entityTypeOf(id) : undefined;
        return answer(engine.getField(id, field));
      })) as Ears['getField'],

    create: ((type: string, row: Fields = {}) => write('create', () => insert(type, row))) as Ears['create'],
    upsert: ((type: string, row: Fields & { id: Id }) =>
      write('upsert', () => {
        const { id, ...changes } = row;
        refuseOtherType('upsert', type, id);
        if (!exists(id)) return insert(type, row);
        // A code it has already is no change of it
        if (changes.shortCode !== undefined && changes.shortCode === engine.getField(id, 'shortCode')) delete changes.shortCode;
        change(`upsert('${type}')`, id, Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)), true);
        return id;
      })) as Ears['upsert'],
    update: ((id: Id, changes: Fields, { touch = true }: WriteOptions = {}) =>
      write('update', () => change('update', id, changes, touch))) as Ears['update'],
    trash: (id, at = now()) =>
      write('trash', () => {
        mustExist(id, 'trash');
        if (trashedAt(id) !== undefined) return;
        notes(id);
        engine.batch((batch) => batch.patch(id, { trashedAt: at }).trash(id));
      }),
    restore: (id) =>
      write('restore', () => {
        mustExist(id, 'restore');
        if (trashedAt(id) === undefined) return;
        notes(id);
        engine.batch((batch) => batch.restore(id).unset(id, ['trashedAt']));
      }),
    destroy: (id) =>
      write('destroy', () => {
        notes(id);
        noteEndsOf(id, undefined, 'both');
        engine.destroy(id);
      }),
    link: (source, kind, target, options: WeightedLinkOptions = {}) =>
      write('link', () => {
        const held = linkedAlready(source, kind, target);
        const { info = held?.info, weight = held?.weight } = options;
        if (held && weight === held.weight && sameAnswer(info, held.info)) return;
        amend([source, target], (batch) => {
          if (held) batch.unlink(source, kind, target);
          batch.link(source, kind, target, { ...(info != null && { info }), ...(weight !== undefined && weight !== 1 && { weight }) });
        });
      }),
    unlink: (source, kind, target) =>
      write('unlink', () => {
        if (linkedAlready(source, kind, target)) amend([source, target], (batch) => batch.unlink(source, kind, target));
        else mustExist(source, 'unlink');
      }),
    unlinkAll: (source, kind) =>
      write('unlinkAll', () => {
        mustExist(source, 'unlinkAll');
        noteEndsOf(source, kind);
        amend([source], (batch) => (kind === undefined ? batch.unlinkAll(source) : batch.unlinkAll(source, kind)));
      }),

    transact: (fn, options) => commit(fn, options).value,
    transactOrRead,
    commit,
    changedBy(run) {
      const before = changed;
      const own = (changed = new Set());
      try {
        run();
      } finally {
        changed = before;
        notes(...own);
      }
      return own;
    },
    savepoint: (fn) => {
      if (!units.isOpen()) throw new WriteOutsideUnitError('savepoint');
      return commit(fn).value;
    },
    afterCommit: units.afterCommit,
    newId: ((type: string) => newRowId(type, now())) as Ears['newId'],
    now,
    lastCommit: () => engine.lastCommit(),
    catalog: () => read(() => engine.read(() => catalogOf(engine) as never) as unknown as Catalog),

    watch<T>(
      readIt: () => T,
      heard: ((value: T, commit: number) => void) | WatchObserver<T>,
      { label = 'unnamed' }: { label?: string } = {},
    ) {
      const { next, error: failed }: WatchObserver<T> = typeof heard === 'function' ? { next: heard } : heard;
      type Found = { value: T } | { error: unknown };
      const isPassing = (error: unknown) => isEarsError(error) && PASSING_READ_FAILURES.has(error.code);
      const isDatabases = (error: unknown) => isEarsError(error) && (error.code === 'SNAPSHOT_EXPIRED' || isFatalHandleError(error.code));
      let last: Found | undefined;
      let isStopped = false;
      const hear = (found: Found, commit: number) => {
        const before = last;
        last = found;
        if ('error' in found) {
          if (failed) failed(found.error, commit);
          else console.error(`[ears] The watch "${label}" failed:`, found.error);
        } else if (!before || !('value' in before) || !sameAnswer(before.value, found.value)) next(found.value, commit);
      };
      /** Has a failure heard that is elmdb's to act on, and so is no answer of the read: once that has ended */
      const hearOf = (error: unknown) => {
        const commit = engine.lastCommit();
        void Promise.resolve()
          .then(() => isStopped || hear({ error }, commit))
          .catch((thrown: unknown) => console.error(`[ears] Hearing that the watch "${label}" failed threw:`, thrown));
      };
      const handle = engine.watch(
        (() =>
          recorder.watch(label, (): Found => {
            try {
              return { value: readIt() };
            } catch (error) {
              // These are elmdb's to act on: it reads again, at once or a little later, or ends the watch
              if (isPassing(error)) hearOf(error);
              if (isPassing(error) || isDatabases(error)) throw error;
              return { error };
            }
          })) as never,
        hear,
      );
      return {
        stop: () => {
          isStopped = true;
          handle.stop();
        },
        caughtUp: (options) => handle.caughtUp(options),
      };
    },

    requireUnits: units.enforce,
    assertNoUnit: units.assertNone,
    embeddings: createEmbeddings({ engine, rulesOf: rows.rulesOf, write: (run) => write('embed', run) }),
    calls: counting,
  };
  return ears;
}
