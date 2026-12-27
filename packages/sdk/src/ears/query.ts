// The queries: elmdb's own where it has the step, and the steps it hasn't (walks in the order links were made, a value
// among a list's) worked out here from its answers. Such a step reads the ids so far and goes on from those it found, so
// what follows it is a query of the database again.
import type { EarsEngine, QueryBuilder as Native, QueryFilter } from '@elmdb/ears';
import { EMBEDDED_BY, SEARCH_INDEX, embedIndex, isTextList, type RowRules } from './row-rules.ts';
import { entityTypeOf } from './row-ids.ts';
import type {
  Condition,
  EARS,
  Edge,
  LinkFilter,
  QueryBuilder,
  QueryOptions,
  QueryPlan,
  SearchHit,
  SearchOptions,
  TypedQuery,
  UntypedSchema,
} from './types.ts';

/** What the queries read, and how */
export interface QuerySource {
  engine: EarsEngine;
  rulesOf(type: string): RowRules | undefined;
  /** Runs what reads the database, counted where calls are counted */
  read<T>(ops: () => T): T;
  /** What every row and answer goes through on its way out */
  answer<T>(value: T): T;
}

type Id = EARS.EntityId;
type Row = Record<string, unknown>;
type NativeRow = { readonly id: string; readonly typeName: string; readonly fields: Readonly<Row> };

/** What the engine says of how it ran a query, in the words this package has for it */
function planOf(ran: unknown): QueryPlan {
  const { access_path, chosen_indexes, rows_scanned, links_scanned, rows_returned } = ran as {
    access_path: string;
    chosen_indexes: readonly string[];
    rows_scanned: number;
    links_scanned: number;
    rows_returned: number;
  };
  return {
    accessPath: access_path,
    indexes: chosen_indexes,
    rowsScanned: rows_scanned,
    linksScanned: links_scanned,
    rowsReturned: rows_returned,
  };
}

/** How many a search by meaning answers unless told otherwise */
const NEAREST = 10;

/** What a query of no ids is: nothing, whatever is asked of it. No type says what a field of it would be */
const NOTHING = {
  ofTypes: () => NOTHING,
  whereAll: () => NOTHING,
  orderBy: () => NOTHING,
  offset: () => NOTHING,
  limit: () => NOTHING,
  search: () => NOTHING,
  near: () => NOTHING,
  like: () => NOTHING,
  fuse: () => NOTHING,
  ids: () => [],
  all: () => [],
  hits: () => [],
  count: () => 0,
  exists: () => false,
  groupBy: () => [],
  groupCounts: () => [],
  explain: () => ({ explain: { access_path: 'Empty', chosen_indexes: [], rows_scanned: 0, links_scanned: 0, rows_returned: 0 } }),
} as unknown as Native;

const listOf = <T>(one: T | readonly T[]): readonly T[] => (Array.isArray(one) ? (one as readonly T[]) : [one as T]);

/** Where elmdb keeps what a field held before it was declared as another kind of value */
const PUT_ASIDE = '__archived_';

/** A row as the app has it: its fields beside its id and its type */
export function flatRow({ id, typeName, fields }: NativeRow): Row {
  const row: Row = { id, entityType: typeName };
  for (const name in fields) if (name !== EMBEDDED_BY && !name.startsWith(PUT_ASIDE)) row[name] = fields[name];
  return row;
}

/** Whether two values of a field are the same: a list's or an object's by what is in it */
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const names = Object.keys(a);
  return (
    names.length === Object.keys(b).length && names.every((name) => Object.hasOwn(b, name) && isSame((a as Row)[name], (b as Row)[name]))
  );
}

/** A query part of the way: what the database is asked so far, and what is still to be asked of it */
interface Stage {
  query: Native;
  /** What narrows its rows and the database wasn't told yet: all of it at once, or it finds no index of several fields */
  filters?: readonly QueryFilter[];
  /** The types its rows are of, where they are known */
  types?: readonly string[];
  /** The ids it starts from, while nothing narrowed them. Rows in the trash, and ids of none, are among them */
  ids?: readonly Id[];
  /** The part of the rows that is wanted, not yet asked for, so that two in a row become one */
  slice?: { offset: number; limit?: number };
  /** Whether it was already cut to a part, after which the database takes no order */
  isCut?: true;
  /** Whether its rows have scores */
  isScored?: true;
}

type Step = (stage: Stage) => Stage;

/** What a condition is in the database's words: a bound from below and one from above are one range there */
function filtersOf(field: string, condition: Condition<unknown>): QueryFilter[] {
  const { eq, ne, in: values, gt, gte, lt, lte, startsWith, contains, regex, isNull, isPresent, ...unknown } = condition;
  const [name] = Object.keys(unknown);
  if (name !== undefined) throw new TypeError(`where('${field}') can't compare by "${name}"`);
  const missing = Object.entries(condition).find(([, value]) => value === undefined);
  if (missing) throw new TypeError(`where('${field}') was given nothing to compare "${missing[0]}" with`);

  const lows = [...(gt === undefined ? [] : [[gt, false]]), ...(gte === undefined ? [] : [[gte, true]])];
  const highs = [...(lt === undefined ? [] : [[lt, false]]), ...(lte === undefined ? [] : [[lte, true]])];
  const ranges = (lows.length > highs.length ? lows : highs).map((_bound, at) => ({
    op: 'range',
    field,
    ...(lows[at] && { low: lows[at] }),
    ...(highs[at] && { high: highs[at] }),
  }));
  const isNot = (filter: { op: string; field: string }, holds: boolean) => (holds ? filter : { op: 'not', filter });
  return [
    ...(eq === undefined ? [] : [{ op: 'eq', field, value: eq }]),
    ...(ne === undefined ? [] : [{ op: 'ne', field, value: ne }]),
    ...(values === undefined ? [] : [{ op: 'in', field, values }]),
    ...ranges,
    ...(startsWith === undefined ? [] : [{ op: 'startsWith', field, prefix: startsWith }]),
    ...(contains === undefined ? [] : [{ op: 'contains', field, needle: contains }]),
    ...(regex === undefined ? [] : [{ op: 'regex', field, pattern: regex }]),
    ...(isNull === undefined ? [] : [isNot({ op: 'isNull', field }, isNull)]),
    ...(isPresent === undefined ? [] : [isNot({ op: 'isPresent', field }, isPresent)]),
  ] as QueryFilter[];
}

export function createQuery({ engine, rulesOf, read, answer }: QuerySource): TypedQuery<UntypedSchema> {
  /** Everything a query knows: whether it reaches the trash, how it starts, and its steps */
  interface Plan {
    includeTrashed: boolean;
    start: () => Stage;
    steps: readonly Step[];
  }

  /** Whether the database has the type. One whose pack is gone is in its schema alone */
  const isKnown = (type: string) => rulesOf(type) !== undefined || Object.hasOwn(engine.admin.getSchema().types ?? {}, type);

  /** The rows with these ids. Their types are said, since two types may hold a field of one name as different kinds */
  const fromIds = (ids: readonly Id[], includeTrashed: boolean): Stage => {
    const each = [...new Set(ids)];
    const types = [...new Set(each.map(entityTypeOf))].filter(isKnown);
    if (types.length === 0) return { query: NOTHING, ids: each };
    const all = engine.query.ids(each).ofTypes(types);
    return { query: includeTrashed ? all : all.whereAll([{ op: 'isNull', field: 'trashedAt' }]), ids: each };
  };

  /** The stage with all of it asked of the database: what narrows its rows, and then the part of them that is wanted */
  const cut = ({ filters, ...stage }: Stage): Stage => {
    let query = filters ? stage.query.whereAll(filters) : stage.query;
    if (!stage.slice) return { ...stage, query };
    const { offset, limit } = stage.slice;
    if (offset > 0) query = query.offset(offset);
    if (limit !== undefined) query = query.limit(limit);
    return { query, isCut: true, ...(stage.types && { types: stage.types }), ...(stage.isScored && { isScored: true }) };
  };

  /** What narrows the rows, or puts them in another order, asked of the database */
  const narrow = (stage: Stage, by: (query: Native) => Native): Stage => {
    const { ids: _ids, ...rest } = cut(stage);
    return { ...rest, query: by(rest.query) };
  };
  /** The rows for which these hold too */
  const only = (stage: Stage, filters: readonly QueryFilter[]): Stage => {
    const { ids: _ids, ...rest } = stage.slice ? cut(stage) : stage;
    return { ...rest, filters: [...(rest.filters ?? []), ...filters] };
  };

  const idsOf = (stage: Stage): Id[] => cut(stage).query.ids() as Id[];

  /** `ids` without those in the trash, or of no row */
  const reached = (ids: readonly Id[], includeTrashed: boolean): Id[] =>
    ids.length === 0 ? [] : (fromIds(ids, includeTrashed).query.ids() as Id[]);

  const build = (plan: Plan): QueryBuilder => {
    const { includeTrashed } = plan;
    const next = (step: Step): QueryBuilder => build({ ...plan, steps: [...plan.steps, step] });
    const settled = (): Stage => plan.steps.reduce((stage, step) => step(stage), plan.start());
    /** One look at the database for the query and what it is asked, so its steps agree with each other */
    const ask = <T>(what: (stage: Stage) => T): T => read(() => engine.read((() => what(settled())) as never) as T);

    const edges = (ids: readonly Id[], dir: 'out' | 'in', kinds: readonly string[], types?: readonly string[]): Edge[] => {
      const all = ids.flatMap((id) => kinds.flatMap((relKind) => engine.getEdges(id, { relKind, dir }) as unknown as Edge[]));
      const far = ({ sourceId, targetId }: Edge) => (dir === 'out' ? targetId : sourceId);
      const wanted = types ? all.filter((edge) => types.includes(entityTypeOf(far(edge)))) : all;
      const there = new Set(reached(wanted.map(far), includeTrashed));
      return wanted.filter((edge) => there.has(far(edge)));
    };
    const ends = (found: readonly Edge[], dir: 'out' | 'in'): Id[] => [
      ...new Set(found.map(({ sourceId, targetId }) => (dir === 'out' ? targetId : sourceId))),
    ];

    /** From the rows so far to those at the other end of their links */
    const step = (dir: 'out' | 'in', kinds: string | readonly string[], type?: string | readonly string[]) =>
      next((stage) => {
        const types = type === undefined ? undefined : listOf(type);
        const from = fromIds(ends(edges(idsOf(stage), dir, listOf(kinds), types), dir), true);
        return { ...from, ...(types && { types }) };
      });

    /** From the rows so far to all that their links lead to, nearest first, which none of them is */
    const walk = (dir: 'out' | 'in', kinds: string | readonly string[], type?: string | readonly string[], depth = Infinity) =>
      next((stage) => {
        const types = type === undefined ? undefined : listOf(type);
        const found = new Set<Id>(idsOf(stage));
        const starts = found.size;
        let level: readonly Id[] = [...found];
        for (let far = 0; far < depth && level.length > 0; far += 1) {
          level = ends(edges(level, dir, listOf(kinds)), dir).filter((id) => !found.has(id));
          for (const id of level) found.add(id);
        }
        const all = [...found].slice(starts);
        return { ...fromIds(types ? all.filter((id) => types.includes(entityTypeOf(id))) : all, true), ...(types && { types }) };
      });

    /** By a score, which is then the order */
    const score = (by: (query: Native, stage: Stage) => Native) =>
      next((stage) => ({ ...narrow(stage, (query) => by(query, stage)), isScored: true }));

    const typesOf = ({ types, ids }: Stage) => types ?? (ids && [...new Set(ids.map(entityTypeOf))]);
    /** The index of the embeddings of the rows so far, which are of one entity */
    const embeddingsOf = (stage: Stage): string => {
      const indexes = new Set((typesOf(stage) ?? []).map((type) => rulesOf(type)?.embed).map((embed) => embed && embedIndex(embed)));
      const [index] = indexes;
      if (indexes.size !== 1 || !index) throw new TypeError('A search by meaning needs rows of one entity that declares `embed`');
      return index;
    };

    /** The rows of which `holds`, asked of each one's fields named */
    const sift = (stage: Stage, fields: readonly string[] | undefined, holds: (row: Row) => boolean): Stage => {
      const { query, types } = cut(stage);
      const rows = (fields ? query.all(fields) : query.all()) as readonly NativeRow[];
      const kept = rows.filter((row) => holds(answer(flatRow(row)))).map(({ id }) => id as Id);
      return { ...fromIds(kept, true), ...(types && { types }) };
    };

    /** Whether `field` may be a list in the rows so far, and one whose text the database can look in */
    const listsIn = (stage: Stage, field: string) => {
      const rules = typesOf(stage)?.map((type) => rulesOf(type)?.fields?.[field]);
      if (rules?.length && rules.every((rule) => rule && rule.type !== 'list' && rule.type !== 'any')) return 'none';
      return rules?.length && rules.every(isTextList) ? 'text' : 'some';
    };

    const where = (field: string, is: unknown): Step => {
      if (is === undefined) {
        throw new TypeError(`where('${field}') was given nothing to compare with: { isNull: true } finds the rows without it`);
      }
      const condition: Condition<unknown> = typeof is !== 'object' || is === null || Array.isArray(is) ? { eq: is } : is;
      const { contains, ...rest } = condition;
      if (contains === undefined) {
        const filters = filtersOf(field, condition);
        return (stage) => only(stage, filters);
      }
      const others = filtersOf(field, rest);
      return (stage) => {
        const lists = listsIn(stage, field);
        const text = typeof contains === 'string' && lists !== 'some';
        const near = only(stage, [...others, ...filtersOf(field, text ? { contains } : { isPresent: true })]);
        if (lists === 'none') return near;
        // elmdb finds the lists with a text that this is part of: which of them has the very value is seen here
        return sift(near, [field], (row) => {
          const held = row[field];
          if (Array.isArray(held)) return held.some((one) => isSame(one, contains));
          return typeof held === 'string' && typeof contains === 'string' && held.includes(contains);
        });
      };
    };

    const linked = (operation: string, link: LinkFilter = {}): QueryFilter => {
      const { relKinds, dir = 'out', targetId } = link;
      if ('targetId' in link && (targetId === undefined || targetId === null)) {
        throw new TypeError(`${operation}() was given no row as its targetId: leave the key out for a link with any row`);
      }
      return { op: 'hasLink', ...(relKinds && { relKinds: [...relKinds] }), dir, ...(targetId !== undefined && { targetId }) };
    };

    /** The rows' fields named, or all of them */
    const rows = (stage: Stage, fields?: readonly string[]): Row[] => {
      const { query } = cut(stage);
      if (!fields) return (query.all() as readonly NativeRow[]).map(flatRow);
      return (query.all(stored(fields)) as readonly NativeRow[]).map((row) => picked(row, fields));
    };

    return {
      where: (field: string, is: unknown) => next(where(field, is)),
      hasLink: (link?: LinkFilter) => {
        const filter = linked('hasLink', link);
        return next((stage) => only(stage, [filter]));
      },
      hasNoLink: (link?: LinkFilter) => {
        const filter = linked('hasNoLink', link);
        return next((stage) => only(stage, [{ op: 'not', filter }]));
      },
      ofType: (type: string) =>
        next((stage) => {
          if (!stage.ids || stage.slice) return { ...narrow(stage, (query) => query.ofTypes([type])), types: [type] };
          const ids = stage.ids.filter((id) => entityTypeOf(id) === type);
          return { ...fromIds(ids, includeTrashed), types: [type] };
        }),
      filter: (holds: (row: never) => boolean) => next((stage) => sift(stage, undefined, holds as (row: Row) => boolean)),

      out: (kinds: string | readonly string[], type?: string | readonly string[]) => step('out', kinds, type),
      in: (kinds: string | readonly string[], type?: string | readonly string[]) => step('in', kinds, type),
      descendants: (kinds: string | readonly string[], type?: string | readonly string[], options?: { depth?: number }) =>
        walk('out', kinds, type, options?.depth),
      ancestors: (kinds: string | readonly string[], type?: string | readonly string[], options?: { depth?: number }) =>
        walk('in', kinds, type, options?.depth),

      search: (text: string, options?: SearchOptions) =>
        score((query) => query.search(SEARCH_INDEX, text, { requireAll: true, ...options })),
      near: (vector: readonly number[], { k = NEAREST } = {}) => score((query, stage) => query.near(embeddingsOf(stage), vector, k)),
      like: (id: Id, { k = NEAREST } = {}) => score((query, stage) => query.like(embeddingsOf(stage), id, k)),
      hybrid: (text: string, vector: readonly number[], { k = NEAREST, prefix, requireAll = true }: SearchOptions & { k?: number } = {}) =>
        score((query, stage) =>
          query.fuse([
            [{ kind: 'bm25f', index: SEARCH_INDEX, query: text, requireAll, ...(prefix !== undefined && { prefix }) }, 1],
            [{ kind: 'vectorNear', index: embeddingsOf(stage), vector: [...vector], topK: k }, 1],
          ]),
        ).limit(k),

      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc', options?: { locale?: string }) =>
        next((stage) => {
          const { ids: _ids, ...rest } = cut(stage);
          const from = rest.isCut ? fromIds(rest.query.ids() as Id[], true) : rest;
          return { ...rest, ...from, ids: undefined, isCut: undefined, query: from.query.orderBy(field, dir, options) };
        }),
      offset: (n: number) =>
        next((stage) => {
          const { offset, limit } = stage.slice ?? { offset: 0 };
          return { ...stage, slice: { offset: offset + n, ...(limit !== undefined && { limit: Math.max(0, limit - n) }) } };
        }),
      limit: (n: number) =>
        next((stage) => {
          const { offset, limit } = stage.slice ?? { offset: 0 };
          return { ...stage, slice: { offset, limit: limit === undefined ? n : Math.min(limit, n) } };
        }),

      ids: () => answer(ask(idsOf)),
      all: (fields?: readonly string[]) => answer(ask((stage) => rows(stage, fields))),
      first: (fields?: readonly string[]) =>
        answer(
          ask(
            (stage) =>
              rows({ ...stage, slice: { offset: stage.slice?.offset ?? 0, limit: Math.min(1, stage.slice?.limit ?? 1) } }, fields)[0]
              ?? null,
          ),
        ),
      count: () => ask((stage) => cut(stage).query.count()),
      exists: () => ask((stage) => cut(stage).query.exists()),
      groupBy: (field: string) => answer(ask((stage) => new Map(cut(stage).query.groupBy(field) as [unknown, Id[]][]))),
      groupCounts: (field: string) => answer(ask((stage) => new Map(cut(stage).query.groupCounts(field) as [unknown, number][]))),
      hits: ({ fields, highlights }: { fields?: readonly string[]; highlights?: boolean } = {}) =>
        answer(
          ask((stage) => {
            const { query, isScored } = cut(stage);
            if (!isScored)
              throw new TypeError(
                'hits() answers what search, near, like or hybrid found: ask it of a query that ends in one, and narrow before it',
              );
            const found = query.hits({
              ...(fields && { fields: stored(fields) }),
              ...(highlights && { highlights }),
            }) as readonly (SearchHit & {
              row?: NativeRow;
            })[];
            return found.map(({ row, ...hit }) => ({ ...hit, ...(row && { row: picked(row, fields!) }) }));
          }),
        ),
      outEdges: (kinds: string | readonly string[], type?: string | readonly string[]) =>
        answer(ask((stage) => edges(idsOf(stage), 'out', listOf(kinds), type === undefined ? undefined : listOf(type)))),
      inEdges: (kinds: string | readonly string[], type?: string | readonly string[]) =>
        answer(ask((stage) => edges(idsOf(stage), 'in', listOf(kinds), type === undefined ? undefined : listOf(type)))),
      explain: () => ask((stage) => planOf(cut(stage).query.explain({ kind: 'ids' }).explain)),
      // The implementation answers every type there is, so it is written against none and given its types here
    } as unknown as QueryBuilder;
  };

  const start = (includeTrashed: boolean, from: () => Stage) => build({ includeTrashed, start: from, steps: [] });
  const root = {
    of: (type: string, { includeTrashed = false }: QueryOptions = {}) =>
      start(includeTrashed, () => ({ query: engine.query.of(type, { includeTrashed }), types: [type] })),
    ofTypes: (types: readonly string[], { includeTrashed = false }: QueryOptions = {}) =>
      start(includeTrashed, () => ({ query: engine.query.ofTypes(types, { includeTrashed }), types })),
    ids: (ids: Id | readonly Id[], { includeTrashed = false }: QueryOptions = {}) =>
      start(includeTrashed, () => fromIds(listOf(ids), includeTrashed)),
    allEntities: ({ includeTrashed = false }: QueryOptions = {}) =>
      start(includeTrashed, () => ({ query: engine.query.allEntities({ includeTrashed }) })),
  };
  return root as unknown as TypedQuery<UntypedSchema>;
}

/** The fields that are stored as such: a row's id and type stand beside them */
const stored = (fields: readonly string[]): string[] => fields.filter((field) => field !== 'id' && field !== 'entityType');

const picked = ({ id, typeName, fields }: NativeRow, names: readonly string[]): Row => ({
  id,
  ...(names.includes('entityType') && { entityType: typeName }),
  ...fields,
});
