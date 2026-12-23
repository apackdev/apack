// default-setup's own flows for brain tests, and reading what they ran (flows as DSL: importFlows from the harness)
import * as path from 'node:path';
import { importCompiledContent } from '@apackdev/sdk/utils';
import type { FlowRunStep } from '@apackdev/testing/harness';
import { actionQueries } from '../../src/features/actions/be/repository/index.ts';

/** default-setup's compiled actions, prompts and flows, written as the app's boot apply content them */
export function writeDefaultFlows(): void {
  importCompiledContent({
    compiledDir: path.resolve(__dirname, '../../dist', 'runtime', 'content'),
    include: { library: new Set(), notes: new Set(), settings: new Set() },
  });
}

/** The label of the action an action step ran */
export function actionLabel(step: FlowRunStep): string | undefined {
  const actionId = step.input.actionId as string | undefined;
  return actionId === undefined ? undefined : actionQueries.all().find((a: { id: string }) => a.id === actionId)?.label;
}
