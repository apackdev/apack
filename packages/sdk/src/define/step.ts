// A kind of step that a pack adds to flows, for what an action can't be: one that uses the pack's own code.
import type { Fields, Held } from './fields.ts';
import type { IconName } from './icon.ts';
import type { ScriptScope } from './script.ts';

interface StepParts<F extends Fields> {
  /** What a person reads */
  label: string;
  icon: IconName;
  description?: string;
  /** What it takes: its form in the editor is drawn from these */
  params?: F;
  /** What its answer holds, so later steps are offered these names */
  output?: Fields;
  /** Does it. What it answers is the step's result, which later steps read (`$.steps.<id>`), and an error it throws ends the run */
  run(scope: ScriptScope<Held<F>>): unknown;
}

export interface StepDefinition extends Omit<StepParts<Fields>, 'params' | 'run'> {
  params: Fields;
  run(scope: ScriptScope): unknown;
}

/**
 * A step of a pack's own. The feature that owns it lists it under its name, `steps: { wait }`, and flows name it
 * `<pack>/wait`:
 *
 * ```ts
 * export const wait = defineStep({
 *   label: 'Wait',
 *   icon: 'Timer',
 *   params: { minutes: number({ default: 5, min: 1 }) },
 *   run: ({ params, signal }) => sleep(params.minutes * 60_000, signal),
 * });
 * ```
 *
 * Unlike an action, it isn't shown or changed as text in the app, so it may use whatever its file imports.
 */
export const defineStep = <F extends Fields = {}>({ params, ...step }: StepParts<F>): StepDefinition => ({
  ...(step as Omit<StepDefinition, 'params'>),
  params: params ?? {},
});
