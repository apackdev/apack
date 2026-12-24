// A run as the cards of its flow show it.
import type { RunStatus, RunTree } from '@apackdev/sdk/services';
import { isTruncated } from '@apackdev/sdk/utils/pure';
import { isPlainObject } from '@apackdev/sdk/utils/pure';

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

/** What a node answered, and what else is known of the answer: of a model what it wrote, with how long that was beside it */
export function splitAnswer(run: RunTree): { main?: unknown; rest?: unknown } {
  const result = keptOf(run.result);
  if (run.kind !== 'step' || !isPlainObject(result)) return { main: run.result };
  if (run.type === 'branch') return { main: result.taken ?? undefined };
  if (run.type !== 'model') return { main: run.result };
  const { text, output, ...rest } = result;
  return output === undefined ? { main: text, rest } : { main: output, rest: { text, ...rest } };
}
