// What the Data page reads of the database. Each is a view: it runs again after a commit that changes what it read, so none
// walks more than it shows, and a filter stops at a bound it names.
import { boundEars, entityTypeOf, type EARS } from '@apackdev/sdk/ears';
import { cellOf, type DataCatalog, type DataRow, type DataRows, type LinkedRow, type RowsRequest } from '../data.ts';
import { parseFilter, passesFilter, type TextFilter } from '../filter.ts';

/** How many rows of a type a filter looks through */
const SEARCHED_ROWS = 5_000;
/** How many of them it holds at a time */
const BATCH = 250;
/** How many of the rows it is linked to a row names, for each kind and direction */
const LINKED_ROWS = 50;
/** How many characters of a value a row shows */
const VALUE_LENGTH = 200_000;
/** The fields a row may be called by, the first it has */
const TITLES = ['title', 'label', 'name', 'topic', 'shortCode'];

type Row = Readonly<Record<string, unknown>> & { readonly id: EARS.EntityId };

export function readCatalog(): DataCatalog {
  const { types, relations } = boundEars().catalog();
  return { types: types.map(({ name, count, fields }) => ({ name, rows: count, fields })), relations };
}

/** The rows `request` asks for, or `null` when there is no such type */
export function readRows({ type, sort, filter = '', isInTrash = false, from, count }: RowsRequest): DataRows | null {
  const ears = boundEars();
  const { types } = ears.catalog();
  const held = types.find(({ name }) => name === type);
  if (!held) return null;
  const names = new Set(types.map(({ name }) => name));
  const fields = columnsOf(held.fields);
  const all = isInTrash ? ears.query.of(type, { includeTrashed: true }).where('trashedAt', { isPresent: true }) : ears.query.of(type);
  const total = all.count();
  /** Rows after the first `offset` of them, in the order asked for */
  const page = (offset: number, limit: number): Row[] => {
    if (sort && fields.includes(sort.by)) {
      return all
        .orderBy(sort.by, sort.isDescending ? 'desc' : 'asc')
        .offset(offset)
        .limit(limit)
        .all() as Row[];
    }
    // The newest first, which are the last: the database has them in the order they were made
    const end = Math.max(0, total - offset);
    const start = Math.max(0, end - limit);
    return (
      all
        .offset(start)
        .limit(end - start)
        .all() as Row[]
    ).toReversed();
  };
  const shown = (rows: readonly Row[]) =>
    rows.map((row) => ({
      id: row.id,
      cells: fields.map((field) => (Object.hasOwn(row, field) ? cellOf(row[field], field, (name) => names.has(name)) : null)),
    }));

  // An id is found by its suffix: every row of the type has the type in front of it
  const terms = parseFilter(filter.replaceAll(new RegExp(`\\b${type}-`, 'gi'), ''), fields);
  if (terms.length === 0) return { fields, rows: shown(page(from, count)), total };

  const searched = Math.min(total, SEARCHED_ROWS);
  const found: Row[] = [];
  let matches = 0;
  for (let at = 0; at < searched; at += BATCH) {
    for (const row of page(at, Math.min(BATCH, searched - at))) {
      if (!isFound(row, terms)) continue;
      if (matches >= from && matches < from + count) found.push(row);
      matches += 1;
    }
  }
  return { fields, rows: shown(found), total: matches, ...(searched < total && { searched }) };
}

/** The row with this id, in the trash or not, or `null` when there is none */
export function readRow({ id }: { id: string }): DataRow | null {
  const ears = boundEars();
  const row = ears.get(id as EARS.EntityId) as Row | null;
  if (!row) return null;
  const { id: _id, entityType, ...held } = row;
  const { relations } = ears.catalog();
  return {
    id,
    type: String(entityType),
    isInTrash: held.trashedAt !== undefined,
    fields: columnsOf(Object.keys(held)).flatMap((name) => (name === 'id' ? [] : [{ name, ...bounded(held[name]) }])),
    links: (['out', 'in'] as const).flatMap((direction) => linksOf(row.id, direction, relations)),
  };
}

/** Deletes a row for good, with its links. Whether there was one */
export function deleteRow({ id }: { id: string }): boolean {
  const ears = boundEars();
  if (!ears.get(id as EARS.EntityId)) return false;
  ears.destroy(id as EARS.EntityId);
  return true;
}

function linksOf(id: EARS.EntityId, direction: 'out' | 'in', relations: readonly string[]): DataRow['links'] {
  const ears = boundEars();
  const row = ears.query.ids(id, { includeTrashed: true });
  const edges = direction === 'out' ? row.outEdges(relations) : row.inEdges(relations);
  return Array.from(
    Map.groupBy(edges, ({ relKind }) => relKind),
    ([kind, links]) => {
      const first = links.slice(0, LINKED_ROWS).map((link) => ({ link, end: direction === 'out' ? link.targetId : link.sourceId }));
      const ends = ears.query
        .ids(
          first.map(({ end }) => end),
          { includeTrashed: true },
        )
        .all() as Row[];
      const byId = new Map(ends.map((end) => [end.id, end]));
      const rows = first.map(({ link, end }): LinkedRow => {
        const held = byId.get(end);
        const title = TITLES.map((field) => held?.[field]).find((each) => typeof each === 'string' && each !== '') as string | undefined;
        return {
          id: end,
          type: entityTypeOf(end),
          ...(title !== undefined && { title }),
          ...(held?.trashedAt !== undefined && { isInTrash: true }),
          ...(link.info !== null && { info: link.info }),
          ...(link.weight !== 1 && { weight: link.weight }),
        };
      });
      return { kind, direction, count: links.length, rows };
    },
  );
}

/** Field names in the order of columns: what a row is, what it is called, the rest, and when it was written */
function columnsOf(fields: readonly string[]): string[] {
  const last = ['createdAt', 'updatedAt', 'trashedAt'];
  const rank = (field: string) => (TITLES.includes(field) ? TITLES.indexOf(field) : TITLES.length + 1 + last.indexOf(field) + 1);
  return ['id', ...fields.toSorted((a, b) => rank(a) - rank(b) || a.localeCompare(b))];
}

/** Whether the row passes, by what its fields hold and not by what they are called */
function isFound({ entityType: _type, id, ...held }: Row, filter: TextFilter): boolean {
  const textOf = (value: unknown) => (typeof value === 'string' ? value : value === undefined ? '' : JSON.stringify(value)).toLowerCase();
  const suffix = id.slice(id.indexOf('-') + 1).toLowerCase();
  let whole: string | undefined;
  return passesFilter(filter, (field) => {
    if (field === 'id') return suffix;
    if (field !== undefined) return textOf(held[field]);
    return (whole ??= [suffix, ...Object.values(held).map(textOf)].join(' '));
  });
}

function bounded(value: unknown): { value: unknown; size?: number } {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined || text.length <= VALUE_LENGTH) return { value };
  return { value: `${text.slice(0, VALUE_LENGTH)}…`, size: text.length };
}
