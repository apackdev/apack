// The database as the Data page shows it: what it holds, the rows of a type, one row with all it is linked to, and what
// the console's code answered.

/** What the database holds */
export interface DataCatalog {
  readonly types: readonly { readonly name: string; readonly rows: number; readonly fields: readonly string[] }[];
  readonly relations: readonly { readonly kind: string; readonly count: number }[];
  readonly roles: readonly string[];
}

/** A value as a table shows it, by what it is */
export interface Cell {
  readonly kind: 'text' | 'number' | 'boolean' | 'null' | 'time' | 'row' | 'list' | 'object';
  /** What it says, or how it starts when that is long */
  readonly text: string;
}

export interface RowsRequest {
  readonly type: string;
  /** The field to order by. Without one, the newest first */
  readonly sort?: { readonly by: string; readonly isDescending?: boolean };
  /** Words to look for (`parseFilter`), `field:word` in one field */
  readonly filter?: string;
  readonly isInTrash?: boolean;
  /** How many rows to leave out at the start, and how many to show after them */
  readonly from: number;
  readonly count: number;
}

export interface DataRows {
  /** The names of the columns, `id` first */
  readonly fields: readonly string[];
  /** Each with a cell for every column, `null` where it has no such field */
  readonly rows: readonly { readonly id: string; readonly cells: readonly (Cell | null)[] }[];
  /** How many there are, or how many match */
  readonly total: number;
  /** How many rows the filter looked at, when there are more than it looks at */
  readonly searched?: number;
}

export interface DataRow {
  readonly id: string;
  readonly type: string;
  readonly isInTrash: boolean;
  readonly fields: readonly {
    readonly name: string;
    readonly value: unknown;
    /** How many characters the value has, when only its start is here, as text */
    readonly size?: number;
  }[];
  readonly roles: readonly string[];
  /** What it is linked to: one entry for each kind and direction, `out` where it is the source */
  readonly links: readonly {
    readonly kind: string;
    readonly direction: 'out' | 'in';
    readonly count: number;
    /** The first of them */
    readonly rows: readonly LinkedRow[];
  }[];
}

export interface LinkedRow {
  readonly id: string;
  readonly type: string;
  /** What it calls itself, when it has a field for that */
  readonly title?: string;
  readonly isInTrash?: true;
  readonly info?: unknown;
  readonly weight?: number;
}

/** Code to run on the database, the body of a function that returns its result */
export interface CodeRequest {
  /** A query can only read. A transaction writes, and is undone as a whole when it fails */
  readonly kind: 'query' | 'transaction';
  readonly code: string;
  /** Lets a query take as long as it needs, though nothing else in the app runs meanwhile */
  readonly isUnlimited?: boolean;
  /** How many items of a list to answer. Without it the answer is whole, however large */
  readonly limit?: number;
}

/** What the code returned, as JSON holds it. Without `result` it returned nothing, or, with `size`, too much */
export interface CodeAnswer {
  readonly result?: unknown;
  /** How many items the list has, of which `result` may be the first */
  readonly count?: number;
  /** How many characters the result has as JSON, when that is too many to answer with */
  readonly size?: number;
  readonly ms: number;
}

/** Code the user kept to run again, one of its name for each kind */
export interface SavedQuery extends Pick<CodeRequest, 'kind' | 'code'> {
  readonly id: string;
  readonly name: string;
}

/** How a result is shown */
export type ResultShape =
  | { readonly kind: 'rows'; readonly fields: readonly string[]; readonly rows: readonly ResultRow[] }
  /** A list with something else than objects in it */
  | { readonly kind: 'values'; readonly cells: readonly Cell[] }
  /** What `explain()` answers: how the database found the rows */
  | {
      readonly kind: 'explanation';
      readonly found: number;
      readonly visited: number;
      readonly ms: number;
      readonly stages: readonly Stage[];
    }
  | { readonly kind: 'object'; readonly value: object }
  | { readonly kind: 'value'; readonly cell: Cell };

export interface ResultRow {
  /** The row's own id, when it is an entity */
  readonly id?: string;
  readonly value: object;
  readonly cells: readonly (Cell | null)[];
}

/** One step of finding a query's rows: the index it read, how many rows it looked at and how many it kept */
export interface Stage {
  readonly stage: string;
  readonly index?: string;
  readonly visited: number;
  readonly kept: number;
  readonly ms: number;
}

export function shapeOf(result: unknown, isType: (name: string) => boolean): ResultShape {
  if (!isHeld(result)) return { kind: 'value', cell: cellOf(result, '', isType) };
  if (!Array.isArray(result)) {
    if (!isExplanation(result)) return { kind: 'object', value: result };
    const { ids, visited, ms, stages } = result;
    return { kind: 'explanation', found: ids.length, visited, ms, stages };
  }
  const isRows = result.every((item) => isHeld(item) && !Array.isArray(item));
  if (result.length === 0 || !isRows) return { kind: 'values', cells: result.map((item) => cellOf(item, '', isType)) };
  const items = result as Record<string, unknown>[];
  const fields = [...new Set(items.flatMap((item) => Object.keys(item)))];
  const rows = items.map((value) => ({
    ...(typeof value.id === 'string' && isRowId(value.id, isType) && { id: value.id }),
    value,
    cells: fields.map((field) => (Object.hasOwn(value, field) ? cellOf(value[field], field, isType) : null)),
  }));
  return { kind: 'rows', fields, rows };
}

const isHeld = (value: unknown): value is object => typeof value === 'object' && value !== null;

function isExplanation(value: object): value is { ids: unknown[]; visited: number; ms: number; stages: Stage[] } {
  const { ids, visited, ms, stages } = value as Record<string, unknown>;
  return (
    Array.isArray(ids)
    && typeof visited === 'number'
    && typeof ms === 'number'
    && Array.isArray(stages)
    && stages.every((stage) => isHeld(stage) && 'stage' in stage && typeof stage.stage === 'string')
  );
}

/** How much of a value a cell shows */
const CELL_LENGTH = 200;

/** `value` as the cell of a table. `isType` says whether a name is an entity type, for the ids among the values */
export function cellOf(value: unknown, field: string, isType: (name: string) => boolean): Cell {
  if (value === null || value === undefined) return { kind: 'null', text: 'null' };
  if (typeof value === 'number') return { kind: isMoment(value, field) ? 'time' : 'number', text: String(value) };
  if (typeof value === 'boolean') return { kind: 'boolean', text: String(value) };
  if (typeof value === 'object') return { kind: Array.isArray(value) ? 'list' : 'object', text: cut(startOfJson(value, CELL_LENGTH)) };
  const text = String(value);
  return { kind: isRowId(text, isType) ? 'row' : 'text', text: cut(text) };
}

const cut = (text: string) => (text.length > CELL_LENGTH ? `${text.slice(0, CELL_LENGTH)}…` : text);

/** Whether `text` is an entity's id, `<Type>-<suffix>` */
export function isRowId(text: string, isType: (name: string) => boolean): boolean {
  const type = text.slice(0, text.indexOf('-'));
  return type !== '' && !/\s/.test(text) && isType(type);
}

/** Whether a number is a moment in ms: a field called after one, and a value from 2001 up to 2286 */
const isMoment = (value: number, field: string) => /(^at|At|[Tt]imestamp|[Dd]ate|Time)$/.test(field) && value >= 1e12 && value < 1e13;

/** `value` as JSON, up to about `length` characters: what isn't shown isn't written either, however much it is */
function startOfJson(value: unknown, length: number): string {
  if (typeof value !== 'object' || value === null) {
    return JSON.stringify(typeof value === 'string' ? value.slice(0, length + 1) : value) ?? 'null';
  }
  const isList = Array.isArray(value);
  let text = '';
  for (const [key, held] of Object.entries(value)) {
    if (text.length > length) break;
    text += `${text && ','}${isList ? '' : `${JSON.stringify(key)}:`}${startOfJson(held, length - text.length)}`;
  }
  return isList ? `[${text}]` : `{${text}}`;
}
