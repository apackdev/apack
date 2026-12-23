// The flows there are now, what the running packs ship under what the user made of it, and what there is to build one from.
import { getFlowEvents, getShippedFlows } from '@apackdev/sdk/framework';
import { query } from '#features/scripts/doors.ts';
import { all as scriptSummaries } from '#features/scripts/views.ts';
import { BY_HAND, type FlowCatalog } from './model/catalog.ts';
import { flowItems, type FlowItem } from './model/items.ts';

export const findFlows = (): FlowItem[] => flowItems(getShippedFlows(), query('Flow').pickAll());

/** A flow by the id that its runs and other flows know it by, or by that of the user's row */
export const findFlow = (id: string): FlowItem | undefined => findFlows().find((flow) => flow.id === id || flow.rowId === id);

export function findCatalog(): FlowCatalog {
  const scripts = scriptSummaries();
  return {
    events: [
      // Whoever runs it hands it what they like
      { name: BY_HAND, label: 'Only when it is run, by you or by another flow', payload: {} },
      ...[...getFlowEvents()].map(([name, payload]) => ({
        name,
        label: payload.title ?? name,
        ...(payload.description !== undefined && { description: payload.description }),
        payload,
      })),
    ],
    actions: scripts.filter(({ kind }) => kind === 'action'),
    prompts: scripts.filter(({ kind }) => kind === 'prompt'),
    steps: [],
    flows: findFlows().map(({ id, label, description, triggers }) => ({
      id,
      label,
      ...(description !== undefined && { description }),
      triggers: triggers.map((trigger) => ({ id: trigger.id, on: trigger.on })),
    })),
  };
}
