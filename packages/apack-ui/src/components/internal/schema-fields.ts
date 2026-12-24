// A JSON Schema read as a form: which fields it has, how each is asked for, and what is wrong with what is written in one.
// It reads no more of a schema than a form needs. What it can't draw is asked for as JSON, so nothing goes missing, and
// whoever stores a value holds it to the whole schema.
import { hotkeyOf, shortcutOfHotkey, type KeyboardShortcut } from '@apackdev/sdk/fe';
import { hasOwn, inWords, isPlainObject, parseShortcut, randomId, type Shortcut } from '@apackdev/sdk/utils/pure';
import { DEFAULT_COLORS } from '../../design/internal/colors.ts';

export type JsonSchema = Readonly<Record<string, unknown>>;

/** Where a value is in what a form holds: the names of the objects around it, and its own */
export type FieldPath = readonly string[];

/** A form in parts, in this order: some of its fields by name, or a component its owner draws, with the fields that are in it */
export type FormLayout = readonly (
  | { readonly title?: string; readonly fields: readonly string[] }
  | { readonly title?: string; readonly component: string; readonly fields?: readonly string[] }
)[];

export interface Choice {
  value: string | number | boolean | null;
  label: string;
}

interface Described {
  name: string;
  label: string;
  help?: string;
  /** What it is as long as nobody says otherwise */
  start?: unknown;
  /** Whether it has to be filled in: it is required, and nothing stands in for it */
  isNeeded: boolean;
  /** Whether it may be left out altogether, and what it is then: absent, or null */
  none?: 'absent' | 'null';
}

interface TextRules {
  placeholder?: string;
  pattern?: string;
  minLength: number;
  maxLength: number;
}

/** What one control asks for */
export type ControlField =
  | (Described & { kind: 'switch' | 'color' | 'json' })
  /** Keys to press together. A hotkey setting holds an object of them, another the shortcut as it is written */
  | (Described & { kind: 'shortcut'; isText: boolean })
  | (Described & { kind: 'choice'; choices: Choice[]; isSegmented: boolean })
  | (Described & { kind: 'number'; min?: number; max?: number; step?: number; unit?: string; isSlider: boolean })
  /** `offered` are some it can be, to choose from, where the schema names any */
  | (Described & TextRules & { kind: 'text'; offered?: string[] })
  | (Described & TextRules & { kind: 'long-text' | 'directory' })
  | (Described & TextRules & { kind: 'names'; offered: string[]; takesOthers: boolean; min: number; max: number });

/** A list of objects, a line each */
export type RowsField = Described & {
  kind: 'rows';
  cells: ControlField[];
  /** What each line gets as it is added, and nobody sees: an id */
  made: SchemaField[];
  min: number;
  max: number;
};

/** Lines of controls: a list of objects, or values of one kind under names nobody fixed */
export type LinesField = RowsField | (Described & { kind: 'record'; rows: RowsField });

export type SchemaField = ControlField | LinesField;

/** A line of a form: a field, or the name of an object whose fields follow, one level further in */
export type FormRow = { path: FieldPath; depth: number } & ({ field: SchemaField } | { heading: string; help?: string });

/** The rows of a part with a component are the component's to draw: a search finds the part by them */
export type FormPart = { title?: string; help?: string; rows: FormRow[]; component?: string };

/** What is wrong in a field, in words, and in a list of lines which cell of which line it is about */
export interface FieldProblem {
  message: string;
  row?: number;
  cell?: string;
}

// ── Reading ──────────────────────────────────────────────────────────────────

const textIn = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const textsIn = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.filter((each) => typeof each === 'string') : undefined;
const numberIn = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const schemaIn = (value: unknown): JsonSchema => (isPlainObject(value) ? value : {});
const isNull = (schema: unknown): boolean => schemaIn(schema).type === 'null';

interface Settled {
  schema: JsonSchema;
  takesNull: boolean;
  /** The definitions it was read from, which a schema that holds itself comes back to */
  within: readonly string[];
}

/** What `#/definitions/Project` names */
function definition(ref: string, root: JsonSchema): JsonSchema {
  const steps = ref.replace(/^#\/?/, '').split('/').filter(Boolean);
  const names = steps.map((step) => decodeURIComponent(step).replace(/~1/g, '/').replace(/~0/g, '~'));
  return schemaIn(valueAt(root, names));
}

/** What a schema comes down to: what its `$ref` names or its one alternative says, with its own words over that */
function settle(schema: JsonSchema, root: JsonSchema, within: readonly string[]): Settled {
  const { $ref, allOf, anyOf, oneOf, ...own } = schema;
  let settled: Settled = { schema: own, takesNull: false, within };
  const take = (other: JsonSchema, from: readonly string[]) => {
    const taken = settle(other, root, from);
    settled = { schema: { ...taken.schema, ...own }, takesNull: settled.takesNull || taken.takesNull, within: taken.within };
  };
  if (typeof $ref === 'string') {
    // One that holds itself has no end to draw
    if (within.includes($ref)) return settled;
    take(definition($ref, root), [...within, $ref]);
  }
  const alternatives = [allOf, anyOf, oneOf].find(Array.isArray) ?? [];
  const others = alternatives.filter((each) => !isNull(each));
  if (others.length === 1) take(schemaIn(others[0]), settled.within);
  settled.takesNull ||= others.length < alternatives.length;

  const { type, enum: values } = settled.schema;
  if (Array.isArray(type)) {
    const types = type.filter((each) => each !== 'null');
    settled.takesNull ||= types.length < type.length;
    settled.schema = { ...settled.schema, type: types.length === 1 ? types[0] : undefined };
  }
  if (Array.isArray(values) && values.includes(null)) {
    settled.takesNull = true;
    settled.schema = { ...settled.schema, enum: values.filter((value) => value !== null) };
  }
  return settled;
}

/** The object a property is in, as far as reading the property needs it */
interface Holder {
  root: JsonSchema;
  required: readonly unknown[];
  /** What the object starts as */
  start?: unknown;
}

const holderOf = ({ schema }: Settled, root: JsonSchema, start?: unknown): Holder => ({
  root,
  required: Array.isArray(schema.required) ? schema.required : [],
  start,
});

const propertiesOf = ({ schema, within }: Settled, root: JsonSchema): [string, Settled][] =>
  Object.entries(schemaIn(schema.properties)).map(([name, property]) => [name, settle(schemaIn(property), root, within)]);

function readRows(settled: Settled, root: JsonSchema, start: unknown, at: FieldPath): FormRow[] {
  const holder = holderOf(settled, root, start);
  return propertiesOf(settled, root).flatMap(([name, property]): FormRow[] => {
    // What a feature keeps in its settings by itself, and nobody sets
    if (property.schema.readOnly === true) return [];
    const [path, depth] = [[...at, name], at.length];
    const field = readField(name, property, holder);
    const isGroup = field.kind === 'json' && property.schema.type === 'object' && !property.takesNull;
    const rows = isGroup ? readRows(property, root, field.start, path) : [];
    return rows.length > 0 ? [{ path, depth, heading: field.label, help: field.help }, ...rows] : [{ path, depth, field }];
  });
}

function readField(name: string, settled: Settled, holder: Holder): SchemaField {
  const { schema, takesNull } = settled;
  const given = valueAt(holder.start, [name]);
  const start = given === undefined ? schema.default : given;
  const isRequired = holder.required.includes(name);
  const described: Described = {
    name,
    label: textIn(schema.title) ?? inWords(name),
    help: textIn(schema.description),
    start,
    isNeeded: isRequired && start === undefined && !takesNull,
    none: takesNull ? 'null' : isRequired || start !== undefined ? undefined : 'absent',
  };
  const control = schema['x-control'];
  if (Array.isArray(schema.enum)) return { ...described, kind: 'choice', ...readChoices(schema, described.none) };
  switch (schema.type) {
    case 'boolean':
      if (!takesNull) return { ...described, kind: 'switch' };
      return {
        ...described,
        kind: 'choice',
        ...readChoices({ 'x-labels': { true: 'On', false: 'Off' }, 'x-placeholder': 'Not set', ...schema, 'enum': [true, false] }, 'null'),
      };
    case 'number':
    case 'integer': {
      const [min, max] = [numberIn(schema.minimum), numberIn(schema.maximum)];
      const step = numberIn(schema.multipleOf) ?? (schema.type === 'integer' ? 1 : undefined);
      const isSlider = control === 'slider' && min !== undefined && max !== undefined && !described.none;
      return { ...described, kind: 'number', min, max, step, unit: textIn(schema['x-unit']), isSlider };
    }
    case 'string': {
      if (control === 'color') return { ...described, kind: 'color' };
      if (control === 'shortcut') return { ...described, kind: 'shortcut', isText: true };
      if (control === 'directory') return { ...described, kind: 'directory', ...readText(schema) };
      if (control === 'textarea') return { ...described, kind: 'long-text', ...readText(schema) };
      return { ...described, kind: 'text', offered: textsIn(schema.examples), ...readText(schema) };
    }
    case 'array':
      return readList(settled, described, holder.root);
    case 'object':
      if (control === 'shortcut') return { ...described, kind: 'shortcut', isText: false };
      return readRecord(settled, described, holder.root);
    default:
      return { ...described, kind: 'json' };
  }
}

const readText = (schema: JsonSchema): TextRules => ({
  placeholder: textIn(schema['x-placeholder']),
  pattern: textIn(schema.pattern),
  minLength: numberIn(schema.minLength) ?? 0,
  maxLength: numberIn(schema.maxLength) ?? Infinity,
});

/** A value nobody named: `keep-existing` in words, and one that is no name, such as `GET` or `gpt-5`, as it is */
const nameOf = (value: Choice['value']): string =>
  value === null ? 'None' : /^[a-z][a-zA-Z_-]*$/.test(String(value)) ? inWords(String(value)) : String(value);

function readChoices(schema: JsonSchema, none: Described['none']): { choices: Choice[]; isSegmented: boolean } {
  const labels: Record<string, unknown> = { null: schema['x-placeholder'], ...schemaIn(schema['x-labels']) };
  const choice = (value: Choice['value']): Choice => ({ value, label: textIn(labels[String(value)]) ?? nameOf(value) });
  const isValue = (value: unknown): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value);
  const choices = (schema.enum as unknown[]).filter(isValue).map(choice);
  return { choices: none ? [choice(null), ...choices] : choices, isSegmented: schema['x-control'] === 'segmented' };
}

const sizeOf = (schema: JsonSchema) => ({ min: numberIn(schema.minItems) ?? 0, max: numberIn(schema.maxItems) ?? Infinity });

function readList({ schema, takesNull, within }: Settled, described: Described, root: JsonSchema): SchemaField {
  const item = settle(schemaIn(schema.items), root, within);
  if (takesNull || item.takesNull) return { ...described, kind: 'json' };
  if (item.schema.type === 'string') {
    return {
      ...described,
      kind: 'names',
      ...readText({ 'x-placeholder': schema['x-placeholder'], ...item.schema }),
      ...sizeOf(schema),
      offered: textsIn(item.schema.enum ?? item.schema.examples) ?? [],
      takesOthers: !item.schema.enum,
    };
  }
  const holder = holderOf(item, root);
  const fields = propertiesOf(item, root).map(([name, property]) => ({
    field: readField(name, property, holder),
    isMade: property.schema.readOnly === true,
  }));
  const cells = fields.filter(({ isMade }) => !isMade).map(({ field }) => field);
  const made = fields.filter(({ isMade }) => isMade).map(({ field }) => field);
  if (cells.length === 0 || !cells.every(isCell)) return { ...described, kind: 'json' };
  return { ...described, kind: 'rows', cells, made, ...sizeOf(schema) };
}

function readRecord({ schema, takesNull, within }: Settled, described: Described, root: JsonSchema): SchemaField {
  if (takesNull || isPlainObject(schema.properties) || !isPlainObject(schema.additionalProperties)) return { ...described, kind: 'json' };
  const holder: Holder = { root, required: ['name', 'value'] };
  const cells = [
    readField('name', settle({ type: 'string' }, root, within), holder),
    readField('value', settle(schema.additionalProperties, root, within), holder),
  ];
  if (!cells.every(isCell)) return { ...described, kind: 'json' };
  return { ...described, kind: 'record', rows: { ...described, kind: 'rows', cells, made: [], min: 0, max: Infinity } };
}

/** Whether it fits on a line beside others */
const isCell = (field: SchemaField): field is ControlField =>
  ['text', 'switch', 'color', 'directory', 'choice', 'number'].includes(field.kind);

/**
 * The parts a form is drawn in. A field its layout doesn't name comes last, so none is lost by being forgotten. An object
 * that is all there is to a part is the part itself: its fields are drawn under its name, and not a level further in.
 */
export function readForm(schema: JsonSchema, layout: FormLayout = [], defaults?: unknown): FormPart[] {
  const rows = readRows(settle(schema, schema, []), schema, defaults, []);
  const taken = new Set<string>();
  const take = (names: readonly string[]) => {
    for (const name of names) taken.add(name);
    return names.flatMap((name) => rows.filter(({ path }) => path[0] === name));
  };
  const parts = layout.map((part): FormPart =>
    'component' in part
      ? { title: part.title, component: part.component, rows: take(part.fields ?? []) }
      : partOf(take(part.fields), part.title),
  );
  // Each object the layout leaves out is a part of its own, and the fields between two are one
  const left = rows.filter(({ path }) => !taken.has(path[0]));
  let loose: FormRow[] = [];
  for (const row of left) {
    const isHeading = row.depth === 0 && 'heading' in row;
    if (row.depth === 0 && loose.length > 0 && (isHeading || 'heading' in loose[0])) {
      parts.push(partOf(loose));
      loose = [];
    }
    loose.push(row);
  }
  parts.push(partOf(loose));
  return parts.filter(({ component, rows }) => component !== undefined || rows.length > 0);
}

function partOf(rows: FormRow[], title?: string): FormPart {
  const [first, ...inside] = rows;
  if (!first || !('heading' in first) || inside.some(({ depth }) => depth === 0)) return { title, rows };
  return { title: title ?? first.heading, help: first.help, rows: inside.map((row) => ({ ...row, depth: row.depth - 1 })) };
}

/** The parts of a form with only the lines a search finds. A part found by its own name is all there */
export function searchForm(parts: readonly FormPart[], query: string): FormPart[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const isFound = (...texts: (string | undefined)[]) => {
    const text = texts.join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  };
  return parts.flatMap((part): FormPart[] => {
    if (isFound(part.title, part.help)) return [part];
    const found = part.rows.filter(
      (row) => 'field' in row && isFound(part.title, row.field.label, row.field.help, ...choicesOf(row.field)),
    );
    const isAbove = (path: FieldPath) =>
      found.some((row) => row.path.length > path.length && path.every((name, at) => row.path[at] === name));
    const rows = part.rows.filter((row) => found.includes(row) || ('heading' in row && isAbove(row.path)));
    return rows.length > 0 ? [{ ...part, rows }] : [];
  });
}

const choicesOf = (field: SchemaField): string[] => (field.kind === 'choice' ? field.choices.map(({ label }) => label) : []);

/** What a form of this schema starts as: its defaults, and what is shown where a field that is needed has none, as off for a switch */
export function startOf(schema: JsonSchema): Record<string, unknown> {
  return readRows(settle(schema, schema, []), schema, undefined, []).reduce<Record<string, unknown>>((start, row) => {
    if (!('field' in row)) return start;
    const { field, path } = row;
    return withValue(start, path, field.start ?? (field.isNeeded ? valueFor(field, shownFor(field, undefined)) : undefined));
  }, {});
}

// ── Values in what a form holds ──────────────────────────────────────────────

export const valueAt = (holder: unknown, path: FieldPath): unknown =>
  path.reduce<unknown>((at, name) => (isPlainObject(at) && hasOwn(at, name) ? at[name] : undefined), holder);

/** What a form holds with another value at a path. `undefined` takes away what was there */
export function withValue(holder: unknown, [name, ...rest]: FieldPath, value: unknown): Record<string, unknown> {
  const object: Record<string, unknown> = { ...schemaIn(holder) };
  const next = rest.length > 0 ? withValue(object[name], rest, value) : value;
  if (next === undefined) delete object[name];
  else object[name] = next;
  return object;
}

// ── What a control shows ─────────────────────────────────────────────────────

/** What the control of a field shows for its value: the lines of a record, the text of JSON, an empty text for none */
export function shownFor(field: SchemaField, value: unknown): unknown {
  switch (field.kind) {
    case 'text':
    case 'long-text':
      return typeof value === 'string' ? value : '';
    case 'names':
    case 'rows':
      return Array.isArray(value) ? value : [];
    case 'record':
      return isPlainObject(value) ? Object.entries(value).map(([name, each]) => ({ name, value: each })) : [];
    case 'json':
      return value === undefined ? '' : JSON.stringify(value, null, 2);
    case 'switch':
      return value === true;
    case 'number':
      return value ?? undefined;
    case 'shortcut': {
      const shortcut =
        typeof value === 'string' ? parseShortcut(value) : isPlainObject(value) && shortcutOfHotkey(value as unknown as KeyboardShortcut);
      return shortcut || (field.none ? null : undefined);
    }
    default:
      return value ?? (field.none ? null : undefined);
  }
}

/** The value of a field whose control shows this, when nothing is wrong with it. `undefined` is for one that isn't there */
export function valueFor(field: SchemaField, shown: unknown): unknown {
  const none = field.none === 'null' ? null : undefined;
  switch (field.kind) {
    case 'text':
    case 'long-text':
      return shown === '' && field.none ? none : shown;
    case 'record':
      return Object.fromEntries((shown as { name: string; value: unknown }[]).map(({ name, value }) => [name, value]));
    case 'json':
      return shown === '' ? none : (JSON.parse(shown as string) as unknown);
    case 'shortcut':
      return shown ? (field.isText ? shown : hotkeyOf(shown as Shortcut)) : none;
    default:
      return shown ?? none;
  }
}

/** A line with nothing written in it yet: an id of its own, and the first color that no other line has */
export function newRow({ cells, made }: RowsField, rows: readonly Record<string, unknown>[]): Record<string, unknown> {
  const nextColor = (name: string) =>
    DEFAULT_COLORS.find((color) => rows.every((row) => row[name] !== color)) ?? DEFAULT_COLORS[rows.length % DEFAULT_COLORS.length];
  const startOfCell = (cell: SchemaField) =>
    cell.start ?? (cell.kind === 'color' ? nextColor(cell.name) : valueFor(cell, shownFor(cell, undefined)));
  const values = [...made.map((field) => [field.name, field.start ?? randomId()]), ...cells.map((cell) => [cell.name, startOfCell(cell)])];
  return Object.fromEntries(values.filter(([, value]) => value !== undefined));
}

// ── What is wrong ────────────────────────────────────────────────────────────

/** What is wrong with what a control shows, or with what each cell of each line does: nothing, for what can be kept */
export function problemsWith(field: SchemaField, shown: unknown): FieldProblem[] {
  const problems = (message: string | undefined, at?: Omit<FieldProblem, 'message'>): FieldProblem[] =>
    message ? [{ message, ...at }] : [];
  if (field.kind === 'record') return [...problemsWith(field.rows, shown), ...repeatedNames(shown as { name: string }[])];
  if (field.kind !== 'rows') return problems(problemWith(field, shown));
  const rows = shown as Record<string, unknown>[];
  return [
    ...problems(problemWithSize(field, rows)),
    ...rows.flatMap((row, index) =>
      field.cells.flatMap((cell) => problems(problemWith(cell, shownFor(cell, row[cell.name])), { row: index, cell: cell.name })),
    ),
  ];
}

const repeatedNames = (rows: { name: string }[]): FieldProblem[] =>
  rows.flatMap(({ name }, row) =>
    name !== '' && rows.findIndex((other) => other.name === name) < row
      ? [{ row, cell: 'name', message: 'This name is already there' }]
      : [],
  );

function problemWith(field: ControlField, shown: unknown): string | undefined {
  switch (field.kind) {
    case 'switch':
      return undefined;
    case 'text':
    case 'long-text':
      if (shown === '' && (field.none || (!field.isNeeded && takesBlank(field)))) return undefined;
      return problemWithText(field, shown as string);
    case 'number':
      if (shown === undefined) return field.none ? undefined : 'Write a number';
      return problemWithNumber(field, shown as number);
    case 'choice':
      return field.choices.some(({ value }) => value === shown) ? undefined : 'Choose one of these';
    case 'color':
    case 'directory':
    case 'shortcut':
      return shown === undefined && field.isNeeded ? 'Choose one' : undefined;
    case 'names': {
      const wrong = (shown as string[]).find((name) => problemWithText(field, name) !== undefined);
      return wrong === undefined ? problemWithSize(field, shown as string[]) : `“${wrong}”: ${problemWithText(field, wrong)}`;
    }
    case 'json':
      return problemWithJson(field, shown as string);
  }
}

const matches = (pattern: string | undefined, text: string) => pattern === undefined || new RegExp(pattern, 'u').test(text);
const takesBlank = ({ pattern, minLength }: TextRules) => minLength === 0 && matches(pattern, '');

function problemWithText({ pattern, placeholder, minLength, maxLength }: TextRules, text: string): string | undefined {
  if (text.trim() === '') return 'Write something here';
  if (text.length < minLength) return `Write at least ${minLength} characters`;
  if (text.length > maxLength) return `Write at most ${maxLength} characters`;
  if (matches(pattern, text)) return undefined;
  return placeholder ? `Write it like ${placeholder}` : 'It can’t be written like this';
}

function problemWithNumber({ min, max, step, unit }: ControlField & { kind: 'number' }, value: number): string | undefined {
  const withUnit = (number: number) => (unit ? `${number} ${unit}` : String(number));
  if (min !== undefined && value < min) return `At least ${withUnit(min)}`;
  if (max !== undefined && value > max) return `At most ${withUnit(max)}`;
  // A tenth has no exact binary form, so a number of them is one only this closely
  if (step === undefined || Math.abs(value / step - Math.round(value / step)) < 1e-9) return undefined;
  return step === 1 ? 'Write a whole number' : `In steps of ${withUnit(step)}`;
}

function problemWithSize({ min, max }: { min: number; max: number }, { length }: readonly unknown[]): string | undefined {
  if (length < min) return min === 1 ? 'Keep at least one' : `Keep at least ${min}`;
  return length > max ? `Keep at most ${max}` : undefined;
}

function problemWithJson({ none }: Described, text: string): string | undefined {
  if (text.trim() === '') return none ? undefined : 'Write some JSON';
  try {
    JSON.parse(text);
    return undefined;
  } catch {
    return 'This isn’t JSON';
  }
}
