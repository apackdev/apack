import { findCatalog, findFlow, findFlows } from './find.ts';
import { triggerInWords, type FlowCatalog } from './model/catalog.ts';
import type { FlowItem } from './model/items.ts';
import { problemsOf } from './model/problems.ts';

/** A flow as a list shows it */
export interface FlowSummary extends Pick<FlowItem, 'id' | 'origin' | 'label' | 'description' | 'enabled'> {
  /** What starts it, in words */
  starts: string[];
  /** What keeps it from working, in words */
  problems: string[];
}

export function all(): FlowSummary[] {
  const catalog = findCatalog();
  return findFlows().map((flow) => {
    const { id, origin, label, description, enabled, triggers } = flow;
    return {
      id,
      origin,
      label,
      ...(description !== undefined && { description }),
      enabled,
      starts: triggers.map(({ on }) => triggerInWords(catalog, on)),
      problems: problemsOf(flow, catalog).map(({ text }) => text),
    };
  });
}

export const byId = ({ id }: { id: string }): FlowItem | null => findFlow(id) ?? null;

/** What there is to build a flow from */
export const catalog = (): FlowCatalog => findCatalog();
