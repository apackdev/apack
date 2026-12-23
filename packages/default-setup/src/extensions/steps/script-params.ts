import type { ScriptParams } from '@apackdev/ui/monaco/scripts';

/** What a step's code has in `params` when no value is picked for it: the run so far */
export const RUN_SO_FAR: ScriptParams = {
  event: { type: '_dsl.ExecutionEvent' },
  steps: { type: '_dsl.StepRun[]' },
  lastStep: { type: "Omit<_dsl.StepRun, 'timestamp'> | undefined" },
};
