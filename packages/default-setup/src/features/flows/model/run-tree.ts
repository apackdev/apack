// A run as the cards of its flow show it.
import type { RunStatus, RunTree } from '@apackdev/sdk/services';
import { isTruncated } from '@apackdev/sdk/steps';

/** What became of a step in a run */
export type StepRun = Extract<RunTree, { kind: 'step' }>;

export const STATUS_WORDS: Readonly<Record<RunStatus, string>> = {
  active: 'Running',
  completed: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

/** Each step the run came to, by its id. The steps of another flow that one of them ran are that flow's */
export function stepRuns({ children }: Pick<RunTree, 'children'>): Map<string, StepRun> {
  return new Map(
    children.flatMap((node) =>
      node.kind === 'step' && node.stepId !== undefined ? [[node.stepId, node] as const, ...stepRuns(node)] : [],
    ),
  );
}

/** What was kept of a value that was too long to keep whole, or the value itself */
export const keptOf = (value: unknown): unknown => (isTruncated(value) ? value.value : value);
