import { EARS } from '#generated/ears.ts';
import type { FlowTriggerNode } from './types.ts';

export interface TriggerDedupeWarning {
  kind: 'duplicate-track-key';
  flowId: EARS.EntityId;
  flowRunNodeId: EARS.EntityId;
  eventType?: string;
  label?: string;
  triggerType: string;
  trackKey?: string;
  retainedNodeId?: EARS.EntityId;
  duplicateNodeIds: EARS.EntityId[];
}

export function dedupeMatchingTriggerNodes(
  nodes: FlowTriggerNode[],
  details: { flowId: EARS.EntityId; flowRunNodeId: EARS.EntityId; eventType: string },
): { nodes: FlowTriggerNode[]; warnings: TriggerDedupeWarning[] } {
  return dedupeTriggerNodes(nodes, details);
}

export function dedupeTriggerNodes(
  nodes: FlowTriggerNode[],
  details: { flowId: EARS.EntityId; flowRunNodeId: EARS.EntityId; eventType?: string },
): { nodes: FlowTriggerNode[]; warnings: TriggerDedupeWarning[] } {
  const byTrackKey = new Map<string, FlowTriggerNode>();
  const skippedByTrackKey = new Map<string, FlowTriggerNode[]>();
  const retainedNodes: FlowTriggerNode[] = [];

  for (const node of nodes) {
    if (!node.trackKey) {
      retainedNodes.push(node);
      continue;
    }

    const existing = byTrackKey.get(node.trackKey);
    if (!existing) {
      byTrackKey.set(node.trackKey, node);
      retainedNodes.push(node);
      continue;
    }

    const skipped = skippedByTrackKey.get(node.trackKey) ?? [];
    skipped.push(node);
    skippedByTrackKey.set(node.trackKey, skipped);
  }

  const warnings: TriggerDedupeWarning[] = Array.from(skippedByTrackKey.entries()).map(([trackKey, skipped]) => {
    const retained = byTrackKey.get(trackKey)!;
    return {
      kind: 'duplicate-track-key',
      flowId: details.flowId,
      flowRunNodeId: details.flowRunNodeId,
      eventType: details.eventType ?? retained.eventType,
      label: retained.label,
      triggerType: retained.triggerType,
      trackKey,
      retainedNodeId: retained.id,
      duplicateNodeIds: skipped.map((node) => node.id),
    };
  });

  return {
    nodes: retainedNodes,
    warnings,
  };
}
