// The flows there are now, what the running packs ship under what the user made of it, and what there is to build one from.
import { outputSchema, paramsSchema, type PackStep } from '@apackdev/sdk/define';
import { getFlowEvents, getShippedFlows, getShippedSteps } from '@apackdev/sdk/framework';
import { query } from '#generated/ears.ts';
import { all as scriptSummaries } from '#features/scripts/views.ts';
import { BY_HAND, type FlowCatalog } from './model/catalog.ts';
import { flowItems, type FlowItem } from './model/items.ts';
import type { RunnableScript } from '#features/scripts/run/run.ts';

export const findFlows = (): FlowItem[] => flowItems(getShippedFlows(), query('Flow').pickAll());

/** A flow by the id that its runs and other flows know it by, or by that of the user's row */
export const findFlow = (id: string): FlowItem | undefined => findFlows().find((flow) => flow.id === id || flow.rowId === id);

export function findCatalog(): FlowCatalog {
  const scripts = scriptSummaries();
  return {
    events: [
      // Whoever runs it hands it what they like
      { name: BY_HAND, label: 'Run manually or by another flow', payload: {} },
      ...[...getFlowEvents()].map(([name, payload]) => ({
        name,
        label: payload.title ?? name,
        ...(payload.description !== undefined && { description: payload.description }),
        payload,
      })),
    ],
    actions: scripts.filter(({ kind }) => kind === 'action'),
    prompts: scripts.filter(({ kind }) => kind === 'prompt'),
    steps: [...getShippedSteps()].map(([type, { label, description, icon, params, output }]) => ({
      type,
      label,
      icon,
      ...(description !== undefined && { description }),
      params: paramsSchema(params),
      ...(output && { output: outputSchema(output) }),
    })),
    flows: findFlows().map(({ id, label, description, triggers }) => ({
      id,
      label,
      ...(description !== undefined && { description }),
      triggers: triggers.map((trigger) => ({ id: trigger.id, on: trigger.on })),
    })),
  };
}

/** A step that a running pack added, as something to run */
export function findPackStep(type: PackStep['type']): RunnableScript | undefined {
  const step = getShippedSteps().get(type);
  return step && { kind: 'step', label: step.label, params: paramsSchema(step.params), run: step.run };
}
