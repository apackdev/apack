import { describe, expect, it } from 'vitest';
import { brainCommands } from '../../../../../src/features/brain/be/repository/index.ts';
import { services } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';

describe('brainCommands starting run nodes', () => {
  it('starts an event node under the flow run that heard it, with its payload, its trigger and the flow it walks', () => {
    const flowRun = services.runHistory.start({ kind: 'flow', label: 'Root', flowId: 'Flow-root' as IdOf });

    const event = brainCommands.createEventRunNode({ id: 'Node-trigger', label: 'go', eventType: 'go' }, flowRun.id, {
      text: 'hello',
    });

    expect(services.runHistory.get(event.id)).toMatchObject({
      kind: 'event',
      status: 'active',
      parentId: flowRun.id,
      rootId: flowRun.id,
      nodeId: 'Node-trigger',
      flowId: 'Flow-root',
      triggerType: 'listener',
      payload: { text: 'hello' },
    });
  });
});
