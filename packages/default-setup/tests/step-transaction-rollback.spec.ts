import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/tools/testing/harness';
import { setTestWriteUnitEnforcement } from '@apackdev/sdk/testing';
import { create, query } from '#generated/ears.ts';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { state } from '#generated/state.ts';

afterEach(() => {
  setTestWriteUnitEnforcement(false);
  vi.restoreAllMocks();
});

describe('multi-row step transaction rollback across default-setup systems', () => {
  it('agents: a fork that fails once its messages are copied leaves neither the new thread nor a copy', async () => {
    const source = threadCommands.create({ topic: 'Original thread', instructions: '' });
    const msg = chatCommands.addMessage({ threadId: source.id, text: 'hello', sender: 'user' });
    const app = await startApp({ systems: [] });

    setTestWriteUnitEnforcement(true);
    let copied = 0;
    const copy = chatCommands.copyMessagesUpTo.bind(chatCommands);
    vi.spyOn(chatCommands, 'copyMessagesUpTo').mockImplementation((...args) => {
      copied = copy(...args).size;
      throw new Error('simulated failure after the messages are copied');
    });

    const outcome = await app.ask('agents', 'fork', { threadId: source.id, messageId: msg.id });

    expect(outcome.ok).toBe(false);
    expect(copied).toBe(1);
    expect(query.of('Thread').ids()).toEqual([source.id]);
    expect(query.of('Message').ids()).toEqual([msg.id]);
    takeSystemErrors();
  });

  it('discards queued outgoing broadcasts alongside DB writes when a step throws after calling broadcast()', async () => {
    const source = threadCommands.create({ topic: 'Probe thread', instructions: '' });
    const app = await startApp({ systems: ['threads'] });
    await app.connect();

    setTestWriteUnitEnforcement(true);
    const probe = app.stateSystem.start(
      'default-setup/rollback-probe',
      state<{}, { type: 'WRITE_BROADCAST_AND_THROW' }>()({
        on: {
          WRITE_BROADCAST_AND_THROW: (_ev, { broadcast }) => {
            create('Document', { title: 'ShouldRollBack', content: 'ephemeral' });
            broadcast('threads', { type: 'SHOW_THREAD', threadId: source.id });
            throw new Error('simulated failure after queued broadcast');
          },
        },
      }),
    );

    try {
      app.stateSystem.send(probe, { type: 'WRITE_BROADCAST_AND_THROW' });
      await app.settle();

      expect(query.of('Document').count()).toBe(0);
      expect(app.emitted('threads').filter((e) => e.type === 'SHOW_THREAD')).toEqual([]);
      expect(takeSystemErrors().length).toBeGreaterThan(0);
    } finally {
      app.stateSystem.stop(probe);
    }
  });
});
