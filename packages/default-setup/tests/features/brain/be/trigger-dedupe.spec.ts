import { describe, expect, it } from 'vitest';
import { dedupeMatchingTriggerNodes } from '#features/brain/be/trigger-dedupe.ts';
import type { FlowTriggerNode } from '#features/brain/be/types.ts';
import type { IdOf } from '@apackdev/sdk/define';

describe('brain trigger dedupe', () => {
  it('skips duplicate compiled trigger tracks with the same trackKey', () => {
    const nodes: FlowTriggerNode[] = [
      {
        id: 'Node-a' as IdOf,
        triggerType: 'listener',
        eventType: 'user.message',
        label: 'Claude Code',
        trackKey: 'Claude Code:track:1',
      },
      {
        id: 'Node-b' as IdOf,
        triggerType: 'listener',
        eventType: 'user.message',
        label: 'Claude Code',
        trackKey: 'Claude Code:track:1',
      },
      { id: 'Node-c' as IdOf, triggerType: 'listener', eventType: 'user.message', label: 'Codex', trackKey: 'Codex:track:1' },
    ];

    const deduped = dedupeMatchingTriggerNodes(nodes, {
      flowId: 'Flow-root' as IdOf,
      flowRunNodeId: 'RunNode-root' as IdOf,
      eventType: 'user.message',
    });

    expect(deduped.nodes.map((node) => node.id)).toEqual(['Node-a', 'Node-c']);
    expect(deduped.warnings).toEqual([
      expect.objectContaining({
        kind: 'duplicate-track-key',
        eventType: 'user.message',
        label: 'Claude Code',
        trackKey: 'Claude Code:track:1',
        retainedNodeId: 'Node-a',
        duplicateNodeIds: ['Node-b'],
      }),
    ]);
  });

  it('preserves nodes without trackKey without warning', () => {
    const nodes: FlowTriggerNode[] = [
      { id: 'Node-a' as IdOf, triggerType: 'listener', eventType: 'user.message', label: 'Claude Code' },
      { id: 'Node-b' as IdOf, triggerType: 'listener', eventType: 'user.message', label: 'Claude Code' },
    ];

    const deduped = dedupeMatchingTriggerNodes(nodes, {
      flowId: 'Flow-root' as IdOf,
      flowRunNodeId: 'RunNode-root' as IdOf,
      eventType: 'user.message',
    });

    expect(deduped.nodes.map((node) => node.id)).toEqual(['Node-a', 'Node-b']);
    expect(deduped.warnings).toEqual([]);
  });

  it('preserves parallel tracks with the same event and label when trackKeys differ', () => {
    const nodes: FlowTriggerNode[] = [
      { id: 'Node-a' as IdOf, triggerType: 'listener', eventType: 'user.message', label: 'Claude Code', trackKey: 'Root:track:0' },
      { id: 'Node-b' as IdOf, triggerType: 'listener', eventType: 'user.message', label: 'Claude Code', trackKey: 'Root:track:1' },
    ];

    const deduped = dedupeMatchingTriggerNodes(nodes, {
      flowId: 'Flow-root' as IdOf,
      flowRunNodeId: 'RunNode-root' as IdOf,
      eventType: 'user.message',
    });

    expect(deduped.nodes.map((node) => node.id)).toEqual(['Node-a', 'Node-b']);
    expect(deduped.warnings).toEqual([]);
  });
});
