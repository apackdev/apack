// Scripts: the actions a flow runs, and the prompts a model is asked. A pack ships them as code; a user writes their own
// in the app, or edits a shipped one. Each is a function of one object, which holds everything it may use.
import type { Logger } from '../logger/logger.ts';
import type { Fields, Held } from './fields.ts';
import type { ScriptServices } from './index.ts';

/** What a script is run with */
export interface ScriptScope<P = Readonly<Record<string, unknown>>> {
  /** What it was given, each value as its field says */
  params: P;
  /** What the app and its packs do for it: `services.inference`, `services.filesystem`, … */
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
   * given the text of this function, which has to mean the same away from its file.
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

/** Text to ask a model, made from what it is given: `run: ({ params }) => \`Summarise this:\n${params.text}\`` */
export const definePrompt = <F extends Fields = {}>({
  params,
  ...prompt
}: ScriptParts<F, PromptAnswer> & {
  /** Has the model answer with these fields rather than with text */
  output?: Fields;
}): ScriptDefinition => ({ ...(prompt as Omit<ScriptDefinition, 'kind' | 'params'>), kind: 'prompt', params: params ?? {} });
