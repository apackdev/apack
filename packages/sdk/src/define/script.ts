// Scripts: the actions a flow runs, and the prompts a model is asked. A pack ships them as code; a user writes their own
// in the app, or edits a shipped one. Each is a function of one object, which holds everything it may use.
import type { Logger } from '../logger/logger.ts';
import { defaultsOf, missingDefaults, objectSchema, type Fields, type Held } from './fields.ts';
import type { ScriptServices } from './index.ts';

/** What a script is run with */
export interface ScriptScope<P = Readonly<Record<string, unknown>>> {
  /** What it was given, each value as its field says */
  params: P;
  /** What the app and its packs do for it: `services.inference`, `services.secrets`, … */
  services: ScriptServices;
  /** Aborted when the run is stopped. Hand it to whatever takes one, so that ends with it */
  signal: AbortSignal;
  /** Says how far it is, where the run is shown */
  progress(text: string): void;
  /** Writes to the app's log, under the script's name */
  log: Logger;
}

export interface PromptMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** What a prompt answers: the text to send a model, or the messages where one text isn't enough */
export type PromptAnswer = string | readonly PromptMessage[];

interface ScriptParts<F extends Fields, R> {
  /** What the pack knows it by, in lower case with dashes. Everywhere else it is `<pack>/<id>` */
  id: string;
  /** What a person reads */
  label: string;
  description?: string;
  /** What the list of scripts groups it under */
  category?: string;
  /** What it takes: the form of a step that runs it is drawn from these */
  params?: F;
  /**
   * Does it, using nothing but what is in its brackets: `run({ params, services }) { … }`. A user who edits the script is
   * given the text of this function (`scriptText`), which has to mean the same away from its file.
   */
  run(scope: ScriptScope<Held<F>>): R | Promise<R>;
}

/** An action or a prompt that a pack ships */
export interface ScriptDefinition extends Omit<ScriptParts<Fields, unknown>, 'params' | 'run'> {
  kind: 'action' | 'prompt';
  params: Fields;
  output?: Fields;
  run(scope: ScriptScope): unknown;
}

/**
 * Something a flow can do:
 *
 * ```ts
 * export const openInBrowser = defineAction({
 *   id: 'open-in-browser',
 *   label: 'Open in the browser',
 *   params: { url: text({ label: 'Address' }) },
 *   run({ params, services }) {
 *     services.browser.open(params.url);
 *   },
 * });
 * ```
 *
 * What it answers is the step's result, which later steps read (`$.steps.<id>`).
 */
export const defineAction = <F extends Fields = {}>({
  params,
  ...action
}: ScriptParts<F, unknown> & {
  /** What its answer holds, so later steps are offered these names */
  output?: Fields;
}): ScriptDefinition => ({ ...(action as Omit<ScriptDefinition, 'kind' | 'params'>), kind: 'action', params: params ?? {} });

/** Text to ask a model, made from what it is given: `` run({ params }) { return `Summarise this:\n${params.text}`; } `` */
export const definePrompt = <F extends Fields = {}>({
  params,
  ...prompt
}: ScriptParts<F, PromptAnswer> & {
  /** Has the model answer with these fields rather than with text */
  output?: Fields;
}): ScriptDefinition => ({ ...(prompt as Omit<ScriptDefinition, 'kind' | 'params'>), kind: 'prompt', params: params ?? {} });

/**
 * One of the values a script takes, described: a JSON Schema with the `x-` annotations its form reads. A type rather than
 * an interface, which what takes any JSON Schema wouldn't take
 */
export type ParamSchema = {
  type?: string | readonly string[];
  /** Its name. The one it is given by, in words, when absent */
  title?: string;
  description?: string;
  /** What it is when nothing was given */
  default?: unknown;
  enum?: readonly unknown[];
  /** Some that it can be, offered beside what a person writes */
  examples?: readonly string[];
  properties?: Record<string, ParamSchema>;
  required?: readonly string[];
  items?: ParamSchema;
  additionalProperties?: boolean | ParamSchema;
  anyOf?: readonly ParamSchema[];
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  'x-control'?: string;
  'x-labels'?: Record<string, string>;
  'x-unit'?: string;
  'x-placeholder'?: string;
  /** The types it is the id of a row of */
  'x-entity'?: readonly string[];
};

/** Everything a script takes, by name, as data: what its forms are drawn from, and what a user's own script is stored with */
export type ParamsSchema = Omit<ParamSchema, 'type' | 'properties'> & {
  type: 'object';
  properties: Record<string, ParamSchema>;
};

/** Fields as data, where only what has neither a default nor may be absent is `required` */
export function paramsSchema(fields: Fields): ParamsSchema {
  const { properties } = objectSchema(fields) as unknown as ParamsSchema;
  const defaults = defaultsOf(fields);
  const required = missingDefaults(fields);
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(properties).map(([name, schema]) => [name, name in defaults ? { ...schema, default: defaults[name] } : schema]),
    ),
    ...(required.length > 0 && { required }),
  };
}

/** What a script answers, as data: every field that isn't `optional` is there, and nothing beside them */
export const outputSchema = (fields: Fields): ParamSchema => objectSchema(fields) as ParamSchema;
