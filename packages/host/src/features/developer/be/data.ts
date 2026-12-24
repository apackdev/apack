// What the Data page reads of the database. Each is a view: it runs again after a commit that changes what it read, so none
// walks more than it shows, and a filter stops at a bound it names.
import { boundEars } from '@apackdev/sdk/ears';
import type { EARS } from '@apackdev/sdk/types';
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
  const ears = boundEars();
  const { types, relations, roles } = ears.catalog();
  return {
    // A type of a pack that is gone still has its rows, and nothing can read them until the pack is back
    types: types.filter(({ name }) => ears.isEntityType(name)).map(({ name, count, fields }) => ({ name, rows: count, fields })),
    relations,
    roles,
  };
}

/** The rows `request` asks for, or `null` when there is no such type */
export function readRows({ type, sort, filter = '', isInTrash = false, from, count }: RowsRequest): DataRows | null {
  const ears = boundEars();
  if (!ears.isEntityType(type)) return null;
  const query = isInTrash ? ears.query.trashed : ears.query;
  const held = ears.catalog().types.find(({ name }) => name === type);
  const fields = columnsOf(held?.fields ?? []);
  const all = query(type);
  const ordered = sort && fields.includes(sort.by) ? all.orderBy(sort.by, sort.isDescending ? 'desc' : 'asc') : all.reverse();
  const total = isInTrash ? query(type).count() : (held?.count ?? 0);

  // An id is found by its suffix: every row of the type has the type in front of it
  const terms = parseFilter(filter.replaceAll(new RegExp(`\\b${type}-`, 'gi'), ''), fields);
  const read = (ids: readonly EARS.EntityId[]) => query.ids(ids).pickAll() as Row[];
  const shown = (ids: readonly EARS.EntityId[]) =>
    read(ids).map((row) => ({
      id: row.id,
      cells: fields.map((field) => (Object.hasOwn(row, field) ? cellOf(row[field], field, (name) => ears.isEntityType(name)) : null)),
    }));
  if (terms.length === 0)
    return {
      fields,
      rows: shown(
        ordered
          .limit(from + count)
          .ids()
          .slice(from),
      ),
      total,
    };

  const searched = ordered.limit(SEARCHED_ROWS).ids();
  const found: EARS.EntityId[] = [];
  for (let at = 0; at < searched.length; at += BATCH) {
    for (const row of read(searched.slice(at, at + BATCH))) if (isFound(row, terms)) found.push(row.id);
  }
  return {
    fields,
    rows: shown(found.slice(from, from + count)),
    total: found.length,
    ...(searched.length < total && { searched: searched.length }),
  };
}

/** The row with this id, in the trash or not, or `null` when there is none */
export function readRow({ id }: { id: string }): DataRow | null {
  const ears = boundEars();
  const row = ears.getRow(id as EARS.EntityId) as Row | undefined;
  if (!row) return null;
  const { id: _id, entityType, role: _role, ...held } = row;
  return {
    id,
    type: String(entityType),
    isInTrash: held.trashedAt !== undefined,
    fields: columnsOf(Object.keys(held)).flatMap((name) => (name === 'id' ? [] : [{ name, ...bounded(held[name]) }])),
    roles: ears.getRoles(row.id),
    links: [...linksOf(row.id, 'out'), ...linksOf(row.id, 'in')],
  };
}

/** Deletes a row for good, with its links. Whether there was one */
export function deleteRow({ id }: { id: string }): boolean {
  const ears = boundEars();
  if (!ears.getRow(id as EARS.EntityId)) return false;
  ears.write(id as EARS.EntityId).destroy();
  return true;
}

function linksOf(id: EARS.EntityId, direction: 'out' | 'in'): DataRow['links'] {
  const ears = boundEars();
  const relations = Map.groupBy(ears.findRelations(direction === 'out' ? { source: id } : { target: id }), ({ kind }) => kind);
  return Array.from(relations, ([kind, edges]) => {
    const first = edges.slice(0, LINKED_ROWS).map((edge) => ({ edge, end: direction === 'out' ? edge.target : edge.source }));
    const ends = ears.query.withTrashed.ids(first.map(({ end }) => end)).pick([...TITLES, 'trashedAt']) as Row[];
    const byId = new Map(ends.map((row) => [row.id, row]));
    const rows = first.map(({ edge, end }): LinkedRow => {
      const row = byId.get(end);
      const title = TITLES.map((field) => row?.[field]).find((each) => typeof each === 'string' && each !== '') as string | undefined;
      return {
        id: end,
        type: end.slice(0, end.indexOf('-')),
        ...(title !== undefined && { title }),
        ...(row?.trashedAt !== undefined && { isInTrash: true }),
        ...(edge.info !== undefined && { info: edge.info }),
        ...(edge.weight !== undefined && { weight: edge.weight }),
      };
    });
    return { kind, direction, count: edges.length, rows };
  });
}

/** Field names in the order of columns: what a row is, what it is called, the rest, and when it was written */
function columnsOf(fields: readonly string[]): string[] {
  const last = ['createdAt', 'updatedAt', 'trashedAt'];
  const rank = (field: string) => (TITLES.includes(field) ? TITLES.indexOf(field) : TITLES.length + 1 + last.indexOf(field) + 1);
  const named = fields.filter((field) => field !== 'id' && field !== 'entityType' && field !== 'role');
  return ['id', ...named.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))];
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
