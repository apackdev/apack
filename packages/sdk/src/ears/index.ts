/**
 * The data this process has bound, and the operations on it. The app binds its own (`bindHost`), a test its test
 * runtime's (`startTestRuntime`) and a tool what it opened (`_bindEars`). Each function here acts on that one, and
 * throws while there is none.
 *
 * A pack writes and reads through its `#generated/ears`, which is `packEars` typed by its own entities. The `untyped…`
 * functions here are the same without the compiler's check, for a type known only as the code runs.
 *
 * It is elmdb underneath (`create-ears.ts`), whose engine whoever opened the database keeps: a pack depends on this SDK
 * alone.
 *
 * @packageDocumentation
 */
import type { AppEars } from './create-ears.ts';
import type { Catalog, EarsSchema, Ears, TypedEars, TypedQuery, UntypedSchema } from './types.ts';

export { EarsError, isEarsError, type AfterClock as EarsClock, type EarsErrorCode } from '@elmdb/ears';
export type { AppEars, EarsOptions, OpenEars, RowFacts } from './create-ears.ts';
export type { CallCounting, CallReport, CallSite, WatchCount } from './calls.ts';
export type { DataRules, EmbedRule, FieldRule, FieldType, RelationRules, RowRules } from './row-rules.ts';
export { entityTypeOf } from './row-ids.ts';
export { RESERVED_FIELDS } from './types.ts';
export type {
  BaseEntity,
  Catalog,
  Changes,
  Condition,
  CreateFields,
  EARS,
  Ears,
  EarsSchema,
  Edge,
  EntityNameArg,
  EntityShapes,
  LinkFilter,
  LinkOptions,
  NewRow,
  OptionalField,
  QueryBuilder,
  QueryOptions,
  RequiredField,
  RowArg,
  RowIdentity,
  SearchHighlights,
  QueryPlan,
  SearchHit,
  SearchOptions,
  ShapeOf,
  ShortCode,
  ShortCodeIdentity,
  TypedEars,
  TypedQuery,
  UntypedSchema,
  WatchObserver,
  Watching,
  WeightedLinkOptions,
  WhereValue,
  WritableField,
  WriteOptions,
} from './types.ts';
export {
  _registerWritingWork,
  WROTE_AFTER_ITS_END,
  WROTE_INSIDE_A_STEP,
  WROTE_OUTSIDE_A_STEP,
  WriteAfterEndError,
  WriteInsideUnitError,
  WriteOutsideUnitError,
  type _WritingWork,
} from './write-unit.ts';

let bound: AppEars | undefined;

/** The error of using the data while none is bound */
const NONE_BOUND =
  'No data is bound: the app binds its own when it starts (bindHost from @apackdev/sdk/runtime), '
  + 'unit tests with startTestRuntime() from @apackdev/sdk/testing, and tooling with _bindEars(ears)';

/**
 * Makes `ears` the data this process's operations act on, or none with `undefined`; returns what it replaced, so a
 * tool can put it back. Host-only: the app binds its own through `bindHost`.
 *
 * @internal
 */
export function _bindEars(ears: AppEars | undefined): AppEars | undefined {
  const previous = bound;
  bound = ears;
  return previous;
}

/** What this process has bound, for the app alone: a pack has `boundEars` @internal */
export function _boundAppEars(): AppEars {
  if (!bound) throw new Error(NONE_BOUND);
  return bound;
}

/** The data this process has bound; throws when there is none */
export const boundEars = (): Ears => _boundAppEars();

/** Throws inside a unit of the bound data, for what `afterCommit` would have wait. With no data there is none @internal */
export const _assertNoUnit = (operation: string): void => bound?.assertNoUnit(operation);

/** Every operation, on whatever is bound as it is called */
const operations: TypedEars<UntypedSchema> = {
  query: {
    of: (...args) => boundEars().query.of(...args),
    ofTypes: (...args) => boundEars().query.ofTypes(...args),
    ids: (...args) => boundEars().query.ids(...args),
    allEntities: (...args) => boundEars().query.allEntities(...args),
  } as TypedQuery<UntypedSchema>,
  get: (id) => boundEars().get(id),
  getField: (id, field) => boundEars().getField(id, field),
  create: (...args) => boundEars().create(...args),
  upsert: (type, row) => boundEars().upsert(type, row),
  update: (id, changes, options) => boundEars().update(id, changes, options),
  trash: (id, at) => boundEars().trash(id, at),
  restore: (id) => boundEars().restore(id),
  destroy: (id) => boundEars().destroy(id),
  link: (source, kind, target, options) => boundEars().link(source, kind, target, options),
  unlink: (source, kind, target) => boundEars().unlink(source, kind, target),
  unlinkAll: (source, kind) => boundEars().unlinkAll(source, kind),
  transact: (fn) => boundEars().transact(fn),
  savepoint: (fn) => boundEars().savepoint(fn),
  // With no data there is no unit to wait for
  afterCommit: (fn) => (bound ? bound.afterCommit(fn) : fn()),
  newId: (type) => boundEars().newId(type),
  now: () => boundEars().now(),
};

export const {
  query: untypedQuery,
  get: untypedGet,
  getField: untypedGetField,
  create: untypedCreate,
  upsert: untypedUpsert,
  update: untypedUpdate,
  trash,
  restore,
  destroy,
  link: untypedLink,
  unlink: untypedUnlink,
  unlinkAll: untypedUnlinkAll,
  transact,
  savepoint,
  afterCommit,
} = operations;

/** What the data has in it */
export const catalog = (): Catalog => boundEars().catalog();

/** A pack's operations, typed by its schema: what its `#generated/ears` is */
export const packEars = <D extends EarsSchema>(): TypedEars<D> => operations as unknown as TypedEars<D>;
