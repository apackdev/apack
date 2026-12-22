import { EARS } from '#generated/ears.ts';
import { untypedQuery } from '@apackdev/sdk/ears';
import { stepRegistry, type StepDefinition } from '@apackdev/sdk/steps';

/** A trigger node's row: what every trigger has, and the fields its own type names (`trigger.queryFields`) */
export interface TriggerNodeRow {
  id: EARS.EntityId;
  nodeType: string;
  label?: string;
  trackKey?: string;
  [field: string]: unknown;
}

/** A flow's trigger nodes, of every trigger type a running pack registers, each with the type's definition */
export function triggerNodesOf(flowId: EARS.EntityId): { def: StepDefinition; node: TriggerNodeRow }[] {
  return stepRegistry.triggers().flatMap((def) => {
    const fields = ['id', 'nodeType', 'label', 'trackKey', ...(def.trigger?.queryFields ?? [])];
    // Untyped: each trigger names its own fields, which only some step node types have
    const nodes = untypedQuery.ids(flowId)
      .out(EARS.RelKind.CONTAINS, [EARS.Entity.Node]).pick(fields) as unknown as TriggerNodeRow[];
    return nodes.filter((node) => node.nodeType === def.type).map((node) => ({ def, node }));
  });
}
