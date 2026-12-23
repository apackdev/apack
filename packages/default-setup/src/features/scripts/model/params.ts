// What a script takes: made to fit when it runs, and edited as a list by whoever writes one.
import type { ParamSchema, ParamsSchema } from '@apackdev/sdk/define';
import { isEqual, isPlainObject } from '@apackdev/sdk/utils/pure';

export const NO_PARAMS: ParamsSchema = { type: 'object', properties: {} };

/** `maxTokens` as `Max tokens`, for a param nobody named */
export function inWords(name: string): string {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const labelOf = (name: string, { title }: ParamSchema): string => title ?? inWords(name);

// ── What a script is run with ────────────────────────────────────────────────

/**
 * What was given to a script, made to fit what it takes: a param that wasn't given is its default, and one that was typed
 * is the number or the yes or no it says. Throws, naming every param that can't be.
 */
export function fitParams({ properties, required = [] }: ParamsSchema, given: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const wrong: string[] = [];
  const fitted: Record<string, unknown> = { ...given };
  for (const [name, schema] of Object.entries(properties)) {
    const value = given[name] ?? structuredClone(schema.default);
    if (value === undefined || value === null) {
      if (takesNull(schema) || (value === null && schema.default === null)) fitted[name] = null;
      else if (required.includes(name)) wrong.push(`"${labelOf(name, schema)}" is needed`);
      else delete fitted[name];
      continue;
    }
    const fit = fitValue(value, schema);
    if ('problem' in fit) wrong.push(`"${labelOf(name, schema)}" takes ${fit.problem}, not ${shown(value)}`);
    else fitted[name] = fit.value;
  }
  if (wrong.length > 0) throw new Error(wrong.join('. '));
  return fitted;
}

const typesOf = ({ type }: ParamSchema): string[] => (type === undefined ? [] : Array.isArray(type) ? type : [type]);
const takesNull = (schema: ParamSchema): boolean => typesOf(schema).includes('null') || (schema.anyOf ?? []).some(takesNull);

function fitValue(value: unknown, schema: ParamSchema): { value: unknown } | { problem: string } {
  if (schema.enum) {
    const choice = schema.enum.find((item) => item === value || (item !== null && String(item) === String(value)));
    return choice === undefined ? { problem: `one of ${schema.enum.filter((item) => item !== null).join(', ')}` } : { value: choice };
  }
  const [type] = typesOf(schema).filter((name) => name !== 'null');
  switch (type) {
    case 'string':
      return { value: typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value) };
    case 'number':
    case 'integer':
      return fitNumber(value, schema);
    case 'boolean':
      return ['true', 'false'].includes(String(value)) ? { value: String(value) === 'true' } : { problem: 'yes or no' };
    case 'array':
      return Array.isArray(value) ? { value } : { problem: 'a list' };
    case 'object':
      return isPlainObject(value) ? { value } : { problem: 'an object' };
    default:
      return { value };
  }
}

function fitNumber(value: unknown, { minimum, maximum }: ParamSchema): { value: number } | { problem: string } {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) return { problem: 'a number' };
  if (minimum !== undefined && number < minimum) return { problem: `a number of at least ${minimum}` };
  if (maximum !== undefined && number > maximum) return { problem: `a number of at most ${maximum}` };
  return { value: number };
}

/** A value short enough for a sentence */
function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

// ── What a user's script takes, as they edit it ──────────────────────────────

/** The kinds of value a param of one's own can be, each with its words and the schema it stands for */
export const PARAM_KINDS = {
  text: { label: 'Text', schema: { type: 'string' } },
  long: { label: 'Long text', schema: { 'type': 'string', 'x-control': 'textarea' } },
  number: { label: 'Number', schema: { type: 'number' } },
  switch: { label: 'Yes or no', schema: { type: 'boolean' } },
  choice: { label: 'Choice', schema: { type: 'string', enum: [] } },
  list: { label: 'List', schema: { type: 'array' } },
  object: { label: 'Object', schema: { type: 'object' } },
  any: { label: 'Anything', schema: {} },
} as const satisfies Record<string, { label: string; schema: ParamSchema }>;

export type ParamKind = keyof typeof PARAM_KINDS;

/** One param in the list a person edits. `schema` holds what the list has no field for, so an edit loses none of it */
export interface Param {
  name: string;
  kind: ParamKind;
  isRequired: boolean;
  schema: ParamSchema;
}

export function kindOf(schema: ParamSchema): ParamKind {
  if (schema.enum) return 'choice';
  const [type] = typesOf(schema).filter((name) => name !== 'null');
  if (type === 'string') return schema['x-control'] === 'textarea' ? 'long' : 'text';
  if (type === 'integer') return 'number';
  return (Object.keys(PARAM_KINDS) as ParamKind[]).find((kind) => isEqual(PARAM_KINDS[kind].schema, { type })) ?? 'any';
}

export const paramsOf = ({ properties, required = [] }: ParamsSchema): Param[] =>
  Object.entries(properties).map(([name, schema]) => ({ name, kind: kindOf(schema), isRequired: required.includes(name), schema }));

export function schemaOf(params: readonly Param[]): ParamsSchema {
  const required = params.filter(({ isRequired }) => isRequired).map(({ name }) => name);
  return {
    type: 'object',
    properties: Object.fromEntries(params.map(({ name, schema }) => [name, schema])),
    ...(required.length > 0 && { required }),
  };
}

/** A param of another kind, which keeps its words. What it started as was of the old kind */
export function withKind(param: Param, kind: ParamKind): Param {
  const { title, description } = param.schema;
  return {
    ...param,
    kind,
    schema: { ...structuredClone(PARAM_KINDS[kind].schema as ParamSchema), ...(title && { title }), ...(description && { description }) },
  };
}

/** Why a param can't have a name, or nothing when it can: a script reads it as `params.name` */
export function problemWithName(name: string, others: readonly string[]): string | undefined {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) return 'Letters, digits and _ only, and no digit first';
  return others.includes(name) ? 'Another one has this name' : undefined;
}
