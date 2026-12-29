/**
 * What the data is typed by: ids and rows, the schema a pack's operations are checked against, and the operations.
 *
 * CHANGE CONTROL: these types are a specified contract, and editor completions and error messages depend on their exact
 * form. Don't change them to make one call site compile; fix the call site. Read packages/sdk/TYPED-EARS.md (the
 * contract and the pre-change checklist) first.
 */

export namespace EARS {
  /** An entity type's name. Which there are is each pack's to say, in its data door (`#generated/ears`) */
  export type Entity = string & {};
  /**
   * An entity's id, which starts with its type (`Note-…`), tagged with that type when it is known
   * (`EntityId<'Note'>`). A plain id carries no tag, so it is taken wherever a tagged one is; only an id tagged with
   * another type is refused.
   */
  export type EntityId<E extends string = string> = string extends E
    ? `${string}-${string}`
    : `${string}-${string}` & { readonly __entity?: E };
  /** The name of a kind of link between two entities */
  export type RelKind = string & {};
}

/** What every row has beside its own fields */
export interface BaseEntity {
  id: EARS.EntityId;
  entityType: EARS.Entity;
  createdAt: number;
  updatedAt?: number;
  /** When it was put in the trash. Only a query with `includeTrashed`, and `get`, reach such a row */
  trashedAt?: number;
}

/** The fields the data itself writes. An import may bring some of them along (`RowIdentity`); no change may name one */
export const RESERVED_FIELDS = ['id', 'entityType', 'shortCode', 'createdAt', 'updatedAt', 'trashedAt'] as const;
type ReservedField = (typeof RESERVED_FIELDS)[number];

/** Entity type name → what its rows hold */
export type EntityShapes = { [entityType: string]: object };

/**
 * What a row of a type is in `S`. A type that `S` doesn't declare reads as the fields every row has and `unknown` for
 * the rest, never `any`.
 *
 * The check is wrapped in tuples, so that it doesn't distribute over a union `E`. Distributed, `keyof` of a union with
 * an undeclared member would be the base fields alone, and refuse the fields that all declared members have.
 */
export type ShapeOf<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? S[E] & BaseEntity & { id: EARS.EntityId<E> }
  : BaseEntity & Record<string, unknown>;

/**
 * An entity's name, checked against the names `N` of a schema; `E` is inferred from the argument. A literal has to be
 * one of `N`. A name known only as the code runs (typed `string`) passes, and is checked then. A generic helper
 * constrains its parameter to the schema's names, since a type parameter that isn't resolved can't be checked:
 *
 * ```ts
 * function newestOf<E extends EntityName>(entityType: E) {
 *   return query.of(entityType).orderBy('createdAt', 'desc').first();
 * }
 * ```
 */
export type EntityNameArg<N extends string, E extends string> = string extends E ? E : [E] extends [N] ? E : N;

/** What data is typed against, as one parameter, so that an error names a program's schema and not its parts */
export interface EarsSchema {
  /** What each entity's rows hold */
  shapes: EntityShapes;
  /** What creating one takes: as `shapes`, with a field that has a default optional */
  created: EntityShapes;
  names: string;
  relKinds: string;
  /** The relations whose links carry a weight */
  weightedKinds: string;
}

/** Any name and any field: what the untyped operations are typed by */
export interface UntypedSchema extends EarsSchema {
  shapes: {};
  created: {};
  names: string;
  relKinds: string;
  weightedKinds: string;
}

/** `short code`: `<prefix>-<n>`, numbered as a row is created */
export type ShortCode<P extends string> = `${P}-${number}`;

// ── Reading ──────────────────────────────────────────────────────────────────

/**
 * What a field is compared with: all that is given has to hold. Text is compared by its code points, so `lt` and `gt`
 * put every capital before every small letter.
 */
export interface Condition<V> {
  eq?: V;
  ne?: V;
  in?: readonly V[];
  gt?: V;
  gte?: V;
  lt?: V;
  lte?: V;
  /** Text that starts with this */
  startsWith?: string;
  /** Text that this is part of, or a list with this among its elements */
  contains?: V extends readonly (infer Element)[] ? Element : string;
  /** Text that this regular expression matches. It can't look ahead or behind, nor name a group again */
  regex?: string;
  /** `true` for a field that is absent or `null` */
  isNull?: boolean;
  /** `true` for a field that is there and not `null` */
  isPresent?: boolean;
}

/** What `where` takes for field `K`: what it has to be, or what has to hold of it */
export type WhereValue<S extends EntityShapes, E extends string, K extends keyof ShapeOf<S, E>> =
  | ShapeOf<S, E>[K]
  | null
  | Condition<NonNullable<ShapeOf<S, E>[K]>>;

/** How a query starts */
export interface QueryOptions {
  /** Also reach the rows in the trash, whose `trashedAt` says since when. They aren't reached otherwise */
  includeTrashed?: boolean;
}

/** Which links of a row count */
export interface LinkFilter<Kind extends string = string> {
  /** Any kind when absent */
  relKinds?: readonly Kind[];
  /** The links out of the row, those into it, or either: `out` when absent */
  dir?: 'out' | 'in' | 'both';
  /**
   * What is at the other end: any row when absent. A row in the trash counts for no link. A query throws when the key is
   * there and holds `undefined`, since that may be an id that wasn't found, and every link would match
   */
  targetId?: EARS.EntityId;
}

/** A link, as it is stored */
export interface Edge<Kind extends string = string, Source extends string = string, Target extends string = string> {
  relKind: Kind;
  sourceId: EARS.EntityId<Source>;
  targetId: EARS.EntityId<Target>;
  /** 1 unless the link was given another */
  weight: number;
  /** What the link was given to carry, or `null` */
  info: unknown;
}

export interface SearchOptions {
  /** Whether the last word also stands for the words it starts, as while a person types */
  prefix?: boolean;
  /** Whether a row needs every word, or with `false` any of them. Every word when absent */
  requireAll?: boolean;
}

/** Where the words of a search are in each field: `[element, start, end]`, `element` being that of a list field */
export type SearchHighlights = Record<string, ReadonlyArray<readonly [element: number, start: number, end: number]>>;

/** What a search found */
export interface SearchHit<E extends string = string> {
  id: EARS.EntityId<E>;
  /** The higher, the better it fits */
  score: number;
  /** With `highlights`, where the words are */
  highlights?: SearchHighlights;
}

/** `T` where nothing is inferred from it */
type Known<T> = [T][T extends unknown ? 0 : never];

/** The fields a query of `E` may name, and a row with some of them */
type FieldOf<D extends EarsSchema, E extends string> = keyof ShapeOf<D['shapes'], E> & string;
type Picked<D extends EarsSchema, E extends string, A extends readonly string[]> = { id: EARS.EntityId<E> } & Pick<
  ShapeOf<D['shapes'], E>,
  A[number] & keyof ShapeOf<D['shapes'], E>
>;
type OneOrMore<T> = T | readonly T[];
type TypeArg<D extends EarsSchema, T extends string> = OneOrMore<EntityNameArg<D['names'], T>>;

/**
 * The rows of one entity, or of several, narrowed step by step and read at the end. A step answers a new query, so one
 * can be kept and gone on from more than once. Nothing is read before the end.
 *
 * Rows come in the order they were created, those of `query.ids` in the order of the ids, and those a link leads to in
 * the order they were linked.
 *
 * Field parameters stay `keyof ShapeOf<…> & string`: that form is what gives an editor its completions, and an error the
 * list of what is there. A query of several entities takes the fields they all have.
 */
export interface QueryBuilder<E extends string = string, D extends EarsSchema = UntypedSchema> {
  /**
   * The rows whose field is `is`, or of which it holds:
   *
   * ```ts
   * query.of('Note').where('state', 'open').where('size', { gte: 3, lt: 7 }).where('tags', { contains: tag })
   * ```
   *
   * A field the entity is `indexed` by is looked up; any other is read off each row.
   */
  where<K extends keyof ShapeOf<D['shapes'], E> & string>(field: K, is: WhereValue<D['shapes'], E, K>): QueryBuilder<E, D>;
  /** The rows with a link */
  hasLink(link?: LinkFilter<D['relKinds']>): QueryBuilder<E, D>;
  /** The rows without one: a tree's roots are those with none from a parent, `hasNoLink({ relKinds: ['has'], dir: 'in' })` */
  hasNoLink(link?: LinkFilter<D['relKinds']>): QueryBuilder<E, D>;
  /** The rows of one entity, of a query that has several */
  ofType<T extends string>(type: EntityNameArg<D['names'], T>): QueryBuilder<T, D>;
  /** The rows for which it holds. Every row is read for it, so narrow with `where` first */
  filter(holds: (row: ShapeOf<D['shapes'], E>) => boolean): QueryBuilder<E, D>;

  /** What the rows have links of these kinds to, each once */
  out<T extends string>(kinds: OneOrMore<D['relKinds']>, type: TypeArg<D, T>): QueryBuilder<T, D>;
  out(kinds: OneOrMore<D['relKinds']>): QueryBuilder<string, D>;
  /** What has links of these kinds to the rows, each once */
  in<T extends string>(kinds: OneOrMore<D['relKinds']>, type: TypeArg<D, T>): QueryBuilder<T, D>;
  in(kinds: OneOrMore<D['relKinds']>): QueryBuilder<string, D>;
  /** All that links of these kinds lead to, over any number of them or at most `depth`: a subtree, nearest first */
  descendants<T extends string>(kinds: OneOrMore<D['relKinds']>, type: TypeArg<D, T>, options?: { depth?: number }): QueryBuilder<T, D>;
  descendants(kinds: OneOrMore<D['relKinds']>): QueryBuilder<string, D>;
  /** All that leads here by links of these kinds: in a tree the parent first and the root last */
  ancestors<T extends string>(kinds: OneOrMore<D['relKinds']>, type: TypeArg<D, T>, options?: { depth?: number }): QueryBuilder<T, D>;
  ancestors(kinds: OneOrMore<D['relKinds']>): QueryBuilder<string, D>;

  /** The rows that have the words, best first: what the entity declares as `search` is read */
  search(text: string, options?: SearchOptions): QueryBuilder<E, D>;
  /** The `k` rows whose meaning is nearest to an embedding, nearest first: of an entity that declares `embed` */
  near(vector: readonly number[], options?: { k?: number }): QueryBuilder<E, D>;
  /** The `k` rows most like this one, by meaning */
  like(id: EARS.EntityId, options?: { k?: number }): QueryBuilder<E, D>;
  /** What `search` finds and what is `near`, as one ranking: a row that both find comes before one that either does */
  hybrid(text: string, vector: readonly number[], options?: SearchOptions & { k?: number }): QueryBuilder<E, D>;

  /**
   * By a field, `asc` unless told otherwise; rows without it come first, and `desc` turns the whole order round. Text
   * goes by its code points, or with a `locale` (`'en'`) as people sort it. The last order given is the one that counts.
   */
  orderBy(field: keyof ShapeOf<D['shapes'], E> & string, dir?: 'asc' | 'desc', options?: { locale?: string }): QueryBuilder<E, D>;
  offset(n: number): QueryBuilder<E, D>;
  /** At most `n` rows. An order comes before it */
  limit(n: number): QueryBuilder<E, D>;

  ids(): EARS.EntityId<E>[];
  /** Whole rows, or `id` and the fields named */
  all(): ShapeOf<D['shapes'], E>[];
  all<A extends readonly (keyof ShapeOf<D['shapes'], E> & string)[]>(fields: A): Picked<D, E, A>[];
  /** The first row, or `null` when there is none */
  first(): ShapeOf<D['shapes'], E> | null;
  first<A extends readonly (keyof ShapeOf<D['shapes'], E> & string)[]>(fields: A): Picked<D, E, A> | null;
  count(): number;
  exists(): boolean;
  /** The ids by a field's value, `null` for the rows without it */
  groupBy<K extends FieldOf<D, E>>(field: K): Map<ShapeOf<D['shapes'], E>[K] | null, EARS.EntityId<E>[]>;
  /** How many rows have each value of a field */
  groupCounts<K extends FieldOf<D, E>>(field: K): Map<ShapeOf<D['shapes'], E>[K] | null, number>;
  /** What a `search`, `near`, `like` or `hybrid` found, with the fields named, and with `highlights` where the words are */
  hits<A extends readonly (keyof ShapeOf<D['shapes'], E> & string)[]>(options: {
    fields: A;
    highlights?: boolean;
  }): Array<SearchHit<E> & { row: Picked<D, E, A> }>;
  hits(options?: { highlights?: boolean }): SearchHit<E>[];
  /** Each link of these kinds that leaves the rows, to an entity of `type` when one is given, in the order they were made */
  outEdges<K extends D['relKinds'], T extends string = string>(kinds: OneOrMore<K>, type?: TypeArg<D, T>): Array<Edge<K, E, Known<T>>>;
  /** Each link of these kinds that arrives at them */
  inEdges<K extends D['relKinds'], T extends string = string>(kinds: OneOrMore<K>, type?: TypeArg<D, T>): Array<Edge<K, Known<T>, E>>;
  /** Runs the query and answers how the database found its rows, for whoever wonders why it is slow */
  explain(): QueryPlan;
}

/** How the database found the rows of a query */
export interface QueryPlan {
  /** What it began with: an index, links, or every row there is (`PrimaryScan`) */
  accessPath: string;
  /** The indexes it read */
  indexes: readonly string[];
  /** How many rows and links it went through, and how many rows it answered */
  rowsScanned: number;
  linksScanned: number;
  rowsReturned: number;
}

/** How a query starts. A name and an id go to different functions, so an id where a name is meant doesn't compile */
export interface TypedQuery<D extends EarsSchema> {
  /** The rows of an entity: `query.of('Note')` */
  of<E extends string>(type: EntityNameArg<D['names'], E>, options?: QueryOptions): QueryBuilder<E, D>;
  /** The rows of several */
  ofTypes<E extends string>(types: readonly EntityNameArg<D['names'], E>[], options?: QueryOptions): QueryBuilder<E, D>;
  /** The rows with these ids, in that order. An id that no row has is left out */
  ids<E extends string>(ids: EARS.EntityId<E> | readonly EARS.EntityId<E>[], options?: QueryOptions): QueryBuilder<E, D>;
  /** Every row there is */
  allEntities(options?: QueryOptions): QueryBuilder<string, D>;
}

// ── Writing ──────────────────────────────────────────────────────────────────

/**
 * What a new row may bring along beside its fields: its id, and its times. An import keeps those that its rows had
 */
export interface RowIdentity {
  id?: EARS.EntityId;
  createdAt?: number;
  updatedAt?: number;
}

/** The short code a new row may bring along, in place of the next number, where its entity has them */
export type ShortCodeIdentity<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? ShapeOf<S, E> extends { shortCode?: infer C }
    ? { shortCode?: C }
    : {}
  : { shortCode?: string };

/** The fields a write may name: the declared ones, or any where the entity isn't known */
export type WritableField<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? Exclude<keyof ShapeOf<S, E> & string, ReservedField>
  : string;

/** Those that may be absent, and so may be cleared */
export type OptionalField<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? Extract<{ [K in keyof ShapeOf<S, E>]-?: {} extends Pick<ShapeOf<S, E>, K> ? K : never }[keyof ShapeOf<S, E>], WritableField<S, E>>
  : string;

/** Those a new row can't be without */
export type RequiredField<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? Exclude<WritableField<S, E>, OptionalField<S, E>>
  : never;

/** The fields of a new row */
export type CreateFields<S extends EntityShapes, E extends string> = [E] extends [keyof S]
  ? { [K in keyof ShapeOf<S, E> as K extends RequiredField<S, E> ? K : never]: ShapeOf<S, E>[K] } & {
      [K in keyof ShapeOf<S, E> as K extends OptionalField<S, E> ? K : never]?: ShapeOf<S, E>[K];
    }
  : Record<string, unknown>;

/** The row after the type, which may be left out where nothing is required */
export type RowArg<S extends EntityShapes, E extends string, Row> = [RequiredField<S, E>] extends [never] ? [row?: Row] : [row: Row];

export type NewRow<D extends EarsSchema, E extends string> = CreateFields<D['created'], E>
  & RowIdentity
  & ShortCodeIdentity<D['shapes'], E>;

/** What `update` takes: any of the fields, and `null` to clear one that may be absent */
export type Changes<D extends EarsSchema, E extends string> = [E] extends [keyof D['shapes']]
  ? {
      [K in WritableField<D['shapes'], E> & keyof ShapeOf<D['shapes'], E>]?:
        | ShapeOf<D['shapes'], E>[K]
        | (K extends OptionalField<D['shapes'], E> ? null : never);
    }
  : Record<string, unknown>;

export interface WriteOptions {
  /** `false` for a write that is no edit of the row, as when it was last looked at: `updatedAt` stays as it is */
  touch?: boolean;
}

/** What a link carries. Of a pair that a link of the kind joins already, what isn't given stays */
export interface LinkOptions {
  /** Any data, read back with `outEdges` and `inEdges` */
  info?: unknown;
}

/** What a link of a `weighted` relation carries */
export interface WeightedLinkOptions extends LinkOptions {
  /** 1 when it isn't given */
  weight?: number;
}

/** A program's operations on its data, typed by its schema */
export interface TypedEars<D extends EarsSchema> {
  query: TypedQuery<D>;
  /** The row with an id, in the trash or not, or `null` */
  get<E extends string>(id: EARS.EntityId<E>): ShapeOf<D['shapes'], E> | null;
  /** One field of the row with an id, in the trash or not: `undefined` when the row lacks it, or isn't there */
  getField<E extends string, K extends keyof ShapeOf<D['shapes'], E> & string>(
    id: EARS.EntityId<E>,
    field: K,
  ): ShapeOf<D['shapes'], E>[K] | undefined;

  /** Creates a row and answers its id. A field with a default may be left out: `create('Prompt', { label })` */
  create<E extends string>(type: EntityNameArg<D['names'], E>, ...row: RowArg<D['created'], E, NewRow<D, E>>): EARS.EntityId<E>;
  /** Changes the row that has the `id`, or creates it: `create`'s row, and the `id` */
  upsert<E extends string>(type: EntityNameArg<D['names'], E>, row: NewRow<D, E> & { id: EARS.EntityId }): EARS.EntityId<E>;
  /** Changes the fields given and no other: `update(id, { label })`. `null` clears one that may be absent */
  update<E extends string>(id: EARS.EntityId<E>, changes: Changes<D, E>, options?: WriteOptions): void;
  /** Puts a row in the trash, since `at` or now, with its links. One that is there stays as it is */
  trash(id: EARS.EntityId, at?: number): void;
  /** Takes it out again */
  restore(id: EARS.EntityId): void;
  /** Deletes a row and its links for good */
  destroy(id: EARS.EntityId): void;
  /**
   * Links a row to another. A kind joins two rows once each way: linking them again gives the link that is there the
   * `info` and the `weight` named. An `acyclic` relation refuses a link that would close a circle.
   */
  link<K extends D['relKinds']>(
    source: EARS.EntityId,
    kind: K,
    target: EARS.EntityId,
    // Not distributed over K: a kind typed as a union of weighted and other kinds takes no weight
    options?: [K] extends [D['weightedKinds']] ? WeightedLinkOptions : LinkOptions,
  ): void;
  unlink(source: EARS.EntityId, kind: D['relKinds'], target: EARS.EntityId): void;
  /** Removes every link that leaves a row, of one kind or of all */
  unlinkAll(source: EARS.EntityId, kind?: D['relKinds']): void;

  /**
   * Runs `fn` as one unit: all it writes is kept, or nothing when it throws. It reads what it wrote. `fn` answers
   * at once, never a promise.
   */
  transact<T>(fn: () => T): T;
  /**
   * Runs `fn` so that what it writes is undone when it throws, and nothing else of the unit around it. Outside a unit it
   * is refused (`WriteOutsideUnitError`), as when an `await` came before it.
   */
  savepoint<T>(fn: () => T): T;
  /** Runs `fn` once the unit around this has committed, not at all if it is undone, and at once outside of one */
  afterCommit(fn: () => void): void;

  /** An id for a row to come */
  newId<E extends string>(type: EntityNameArg<D['names'], E>): EARS.EntityId<E>;
  /** The time in milliseconds, by the clock that rows are stamped with */
  now(): number;
}

/**
 * What a watch hears: each result, and why there is none when its read throws. It goes on after that: with the next commit
 * that changes what it read, and where the database itself failed the read, also by itself, a little later each time
 */
export interface WatchObserver<T> {
  next(value: T, commit: number): void;
  error?(error: unknown, commit: number): void;
}

export interface Watching {
  /** Nothing is heard from here on */
  stop(): void;
  /** Resolves once what the commits up to now changed was heard. With `soon`, somebody waits for it */
  caughtUp(options?: { soon?: boolean }): Promise<void>;
}

/** What the data has in it */
export interface Catalog {
  /** Every entity, with how many rows `query.of` finds of it, how many more are in the trash, and the fields they may have */
  types: Array<{ name: string; count: number; trashed: number; fields: string[] }>;
  /** Every kind of link */
  relations: string[];
}

/** The app's data: its operations by any name, and what the app itself does with it */
export interface Ears extends TypedEars<UntypedSchema> {
  /**
   * Hands `heard` what `read` answers, now and whenever a commit changed it: never within a write, a burst of commits
   * as one, and each answer that differs from the last. `read` reads the data and nothing else, since only what it reads
   * there is followed. `label` names it where work is counted.
   */
  watch<T>(read: () => T, heard: ((value: T, commit: number) => void) | WatchObserver<T>, options?: { label?: string }): Watching;
  /** The number of the last commit, which what a watch hears is compared by */
  lastCommit(): number;
  catalog(): Catalog;
}
