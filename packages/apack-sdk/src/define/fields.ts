// The fields an entity's rows and a feature's settings are made of. Each builder says what a value is once, and three
// things follow from it: the TypeScript type, what the database holds a row to, and the JSON Schema a settings page is
// drawn and checked from. Everything here is plain data, so a definition can be read without running anything.
import type { EARS, FieldRule, FieldType } from '@elmdb/ears';

/** The id of an entity of one type: `IdOf<'Prompt'>`. Without a type, of any */
export type IdOf<E extends string = string> = EARS.EntityId<E>;

/** A JSON Schema (draft-07), with the `x-` annotations a settings page reads beside it */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** What a person editing the field is shown */
interface FieldText {
  /** Its name. The field's own, in words, when absent */
  label?: string;
  /** What it does, below it */
  help?: string;
  /** Kept by the feature itself, as the folder last opened is, and so drawn nowhere. In a list its elements can only be removed */
  readOnly?: true;
}

/**
 * One field: what its value is, whether a row may lack it, and what it starts as.
 *
 * Read `Field<T>` as "holds a `T`". `Optional` and `Defaulted` say what a new row may leave out.
 */
export interface Field<T, Optional extends boolean = false, Defaulted extends boolean = false> {
  /** What the database holds a value of it to */
  readonly rule: FieldRule;
  /** What a setting of it is checked against, and drawn from */
  readonly schema: JsonSchema;
  readonly optional: Optional;
  readonly defaulted: Defaulted;
  /** What it starts as, when nobody said. Only a `defaulted` field has one */
  readonly default?: T;
}

/** Fields by name, as `entity`, `object` and a feature's `settings` take them */
export type Fields = Readonly<Record<string, Field<unknown, boolean, boolean>>>;

/** Whether a builder was given a default, read off its option's type */
type Has<D> = [D] extends [undefined] ? false : true;

/** Leaves out what wasn't said, so a schema holds only what its field declares */
function said(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined));
}

/** A field of a value that has a default, or doesn't: the one place the two typed flags are set */
function field<T, D>(rule: FieldRule, schema: Record<string, unknown>, options: FieldText & { default?: D }): Field<T, false, Has<D>> {
  const fallback = options.default as T | undefined;
  return {
    rule,
    schema: said({ ...schema, title: options.label, description: options.help, readOnly: options.readOnly }),
    optional: false,
    defaulted: (fallback !== undefined) as Has<D>,
    ...(fallback !== undefined && { default: fallback }),
  };
}

/**
 * Text.
 *
 * ```ts
 * label: text()
 * category: text({ default: 'General' })
 * instructions: text({ default: '', label: 'Instructions', help: 'Sent with every message.', multiline: true })
 * ```
 */
export function text<D extends string | undefined = undefined>(
  options: FieldText & {
    default?: D;
    /** Edited in several lines */
    multiline?: boolean;
    /** Shown while it is empty */
    placeholder?: string;
    /** What a setting of it must look like, as a regular expression: `^[A-Za-z0-9-]+$` */
    pattern?: string;
    /** Offered to choose from, beside what a person writes, for one text and in a list of them: `list(text({ suggestions: ['debug.*'] }))` */
    suggestions?: readonly string[];
    /** Edited with something other than a text field. A shortcut is recorded, and held as `cmd+shift+p` */
    control?: 'color' | 'directory' | 'shortcut';
  } = {},
): Field<string, false, Has<D>> {
  const { multiline, placeholder, pattern, suggestions, control } = options;
  return field(
    { type: 'string' },
    {
      type: 'string',
      pattern,
      examples: suggestions,
      'x-control': control ?? (multiline ? 'textarea' : undefined),
      'x-placeholder': placeholder,
    },
    options,
  );
}

/** A finite number: `number({ default: 5, min: 1, max: 60, step: 1, unit: 'minutes' })` */
export function number<D extends number | undefined = undefined>(
  options: FieldText & {
    default?: D;
    min?: number;
    max?: number;
    /** What it is a multiple of: 1 for whole numbers */
    step?: number;
    /** Shown after it */
    unit?: string;
    control?: 'slider';
  } = {},
): Field<number, false, Has<D>> {
  const { min, max, step, unit, control } = options;
  return field(
    { type: 'number' },
    { type: 'number', minimum: min, maximum: max, multipleOf: step, 'x-unit': unit, 'x-control': control },
    options,
  );
}

/** True or false */
export function bool<D extends boolean | undefined = undefined>(options: FieldText & { default?: D } = {}): Field<boolean, false, Has<D>> {
  return field({ type: 'boolean' }, { type: 'boolean' }, options);
}

/**
 * One of a few names: `choice({ options: ['open', 'closed'], default: 'open' })`. Give each its words when a person
 * chooses it: `choice({ options: { created: 'Newest first', visited: 'Last opened' }, default: 'created' })`.
 */
export function choice<const K extends string, D extends NoInfer<K> | undefined = undefined>(
  options: FieldText & {
    options: readonly K[] | Readonly<Record<K, string>>;
    default?: D;
    /** Drawn side by side rather than as a menu */
    control?: 'segmented';
  },
): Field<K, false, Has<D>> {
  const named = Array.isArray(options.options) ? undefined : (options.options as Readonly<Record<K, string>>);
  const values = named ? Object.keys(named) : [...(options.options as readonly K[])];
  return field(
    { type: 'enum', values: values.toSorted() },
    { type: 'string', enum: values, 'x-labels': named, 'x-control': options.control },
    options,
  );
}

/** The id of another entity: `thread: id('Thread')`, or of one of several types: `id('Thread', 'Note')` */
export function id<E extends string>(...of: readonly E[]): Field<IdOf<E>> {
  const types = of.toSorted();
  return field<IdOf<E>, undefined>({ type: 'ref', to: types }, { 'type': 'string', 'x-entity': of.length > 0 ? types : undefined }, {});
}

/**
 * Any JSON value, of the type you say it has: `json<Record<string, TemplateInput>>({ default: {} })`. Nothing checks a
 * value against that type, so use `object`, `list` and `record` where they can say it.
 */
export function json<T>(options: FieldText & { default: T }): Field<T, false, true>;
export function json<T>(options?: FieldText): Field<T>;
export function json<T>(options: FieldText & { default?: T } = {}): Field<T, false, boolean> {
  return field<T, unknown>({ type: 'any' }, {}, options);
}

/**
 * A list of one kind of value: `list(text())`, `list(object({ name: text(), color: text() }), { default: [] })`. As a
 * setting it has from `min` to `max` of them.
 */
export function list<T, D extends readonly NoInfer<T>[] | undefined = undefined>(
  of: Field<T, false, boolean>,
  options: FieldText & { default?: D; min?: number; max?: number; control?: 'tags' } = {},
): Field<T[], false, Has<D>> {
  const { min, max, control } = options;
  return field(
    // An element that may be null is held to nothing: the engine's list has elements of one type
    { type: 'list', of: of.rule.nullable ? { type: 'any' } : (of.rule as FieldType) },
    { type: 'array', items: of.schema, minItems: min, maxItems: max, 'x-control': control },
    options,
  );
}

/** Values of one kind under names nobody fixed: `record(text(), { default: {} })` */
export function record<T, D extends Readonly<Record<string, NoInfer<T>>> | undefined = undefined>(
  of: Field<T, false, boolean>,
  options: FieldText & { default?: D } = {},
): Field<Record<string, T>, false, Has<D>> {
  return field({ type: 'any' }, { type: 'object', additionalProperties: of.schema }, options);
}

/**
 * Fields under one name: `object({ name: text(), color: text() })`. It needs no default when every field in it has one,
 * or may be absent.
 */
export function object<F extends Fields, D extends NoInfer<Held<F>> | undefined = undefined>(
  fields: F,
  options: FieldText & {
    default?: D;
    /** Recorded as a person presses it, for the fields of a shortcut: `{ key: text(), modifiers: list(text()), global: optional(bool()) }` */
    control?: 'shortcut';
  } = {},
): Field<Held<F>, false, Has<D> extends true ? true : AllDefaulted<F>> {
  const fallback = options.default ?? (missingDefaults(fields).length === 0 ? defaultsOf(fields) : undefined);
  const made = field<Held<F>, Held<F> | undefined>(
    { type: 'any' },
    { ...objectSchema(fields), 'x-control': options.control },
    { ...options, default: fallback as Held<F> | undefined },
  );
  return made as Field<Held<F>, false, Has<D> extends true ? true : AllDefaulted<F>>;
}

/** May be absent: `outputSchema: optional(json<object>())`. `ChangesOf` clears one with `null` */
export function optional<T>(of: Field<T, false, false>): Field<T, true> {
  return { ...of, rule: { ...of.rule, optional: true }, optional: true };
}

/** Holds a value or `null`: `icon: nullable(text())`. Unlike an `optional` one it is always there */
export function nullable<T, D extends NoInfer<T> | null | undefined = undefined>(
  of: Field<T, false, false>,
  options: { default?: D } = {},
): Field<T | null, false, Has<D>> {
  const { title, description, ...schema } = of.schema;
  return {
    rule: { ...of.rule, nullable: true },
    schema: said({ ...orNull(schema), title, description }),
    optional: false,
    defaulted: (options.default !== undefined) as Has<D>,
    ...(options.default !== undefined && { default: options.default as T | null }),
  };
}

function orNull(schema: Record<string, unknown>): Record<string, unknown> {
  // One of a scalar's values, or nothing: a page draws what it drew without the null
  if (typeof schema.type === 'string' && schema.type !== 'object' && schema.type !== 'array') {
    return { ...schema, type: [schema.type, 'null'], ...(Array.isArray(schema.enum) && { enum: [...schema.enum, null] }) };
  }
  // `{}` takes anything, null included
  return Object.keys(schema).length === 0 ? schema : { anyOf: [schema, { type: 'null' }] };
}

/** What a value of each of `fields` has to be, as one closed JSON Schema object */
export function objectSchema(fields: Fields): JsonSchema {
  const required = Object.keys(fields).filter((name) => !fields[name]!.optional);
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(fields).map(([name, { schema }]) => [name, schema])),
    ...(required.length > 0 && { required }),
    additionalProperties: false,
  };
}

/** What each of `fields` that has a default starts as: a new copy each time, so no two rows share one */
export function defaultsOf(fields: Fields): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([, { defaulted }]) => defaulted)
      .map(([name, { default: value }]) => [name, structuredClone(value)]),
  );
}

/** The fields that must be there and start as nothing */
export function missingDefaults(fields: Fields): string[] {
  return Object.keys(fields).filter((name) => !fields[name]!.optional && !fields[name]!.defaulted);
}

// ── What the fields hold, as types ───────────────────────────────────────────

/** Written out as one object, so an editor shows the fields rather than how they were put together */
export type Simplify<T> = { [K in keyof T]: T[K] } & {};

export type ValueOf<F> = F extends Field<infer T, boolean, boolean> ? T : never;
export type OptionalKeys<F> = { [K in keyof F]: F[K] extends Field<unknown, true, boolean> ? K : never }[keyof F];
export type DefaultedKeys<F> = { [K in keyof F]: F[K] extends Field<unknown, boolean, true> ? K : never }[keyof F];
// Mapped over a key of `F`, so a field keeps its comment and its definition in the editor
export type Must<F, K extends keyof F> = { -readonly [P in K]: ValueOf<F[P]> };
export type May<F, K extends keyof F> = { -readonly [P in K]?: ValueOf<F[P]> };

/** What a value of these fields is */
export type Held<F> = Simplify<Must<F, Exclude<keyof F, OptionalKeys<F>>> & May<F, OptionalKeys<F>>>;

type AllDefaulted<F> = [Exclude<keyof F, OptionalKeys<F> | DefaultedKeys<F>>] extends [never] ? true : false;
