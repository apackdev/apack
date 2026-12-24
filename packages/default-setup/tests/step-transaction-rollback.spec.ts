import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/testing/harness';
import { setTestWriteUnitEnforcement } from '@apackdev/sdk/testing';
import { create, query } from '#generated/ears.ts';
import { threadCommands, chatCommands } from '#features/threads/be/repository/index.ts';
import { actionCommands, actionQueries } from '#features/actions/be/repository/index.ts';
import { promptCommands, promptQueries } from '#features/prompts/be/repository/index.ts';
import { state } from '#generated/state.ts';

afterEach(() => {
  setTestWriteUnitEnforcement(false);
  vi.restoreAllMocks();
});

describe('multi-row step transaction rollback across default-setup systems', () => {
  it('threads: throwing mid-FORK_THREAD after copyMessagesUpTo rolls back the forked thread and copied messages', async () => {
    const source = threadCommands.create({ topic: 'Original thread', instructions: '' });
    const msg = chatCommands.addMessage({ threadId: source.id, text: 'hello', sender: 'user' });
    const app = await startApp({ systems: ['threads'] });
    await app.connect();

    setTestWriteUnitEnforcement(true);
    let copiedMessages = 0;
    const realCopy = chatCommands.copyMessagesUpTo.bind(chatCommands);
    vi.spyOn(chatCommands, 'copyMessagesUpTo').mockImplementation((...args) => {
      copiedMessages++;
      return realCopy(...args);
    });
    // Throw AFTER createThread, linkFork, and copyMessagesUpTo have executed inside the same step.
    vi.spyOn(threadCommands, 'markAsVisited').mockImplementation(() => {
      throw new Error('simulated failure after message copy');
    });

    const outcome = await app.ask('threads', 'FORK_THREAD', {
      threadId: source.id,
      messageId: msg.id,
    });

    expect(outcome.ok).toBe(false);
    expect(copiedMessages).toBe(1);
    expect(query('Thread').ids()).toEqual([source.id]);
    expect(query('Message').ids()).toEqual([msg.id]);
    expect(app.emitted('threads').filter((e) => e.type === 'SHOW_THREAD')).toEqual([]);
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

      expect(query('Document').count()).toBe(0);
      expect(app.emitted('threads').filter((e) => e.type === 'SHOW_THREAD')).toEqual([]);
      expect(takeSystemErrors().length).toBeGreaterThan(0);
    } finally {
      app.stateSystem.stop(probe);
    }
  });

  it('actions: throwing mid-FEATURE_SETTINGS_UPDATED rolls back earlier action renames', async () => {
    const first = actionCommands.create({ label: 'A1', actionFn: 'return 1', category: 'OldCat' });
    const second = actionCommands.create({ label: 'A2', actionFn: 'return 2', category: 'OldCat' });
    const app = await startApp({ systems: ['actions'] });

    setTestWriteUnitEnforcement(true);
    const realUpdate = actionCommands.update;
    let calls = 0;
    vi.spyOn(actionCommands, 'update').mockImplementation((...args) => {
      calls++;
      if (calls === 2) throw new Error('simulated failure on second action');
      return realUpdate(...args);
    });

    await app.send('actions', {
      type: 'FEATURE_SETTINGS_UPDATED',
      settings: { categories: [{ name: 'NewCat' }] },
      changes: { categories: { renames: [{ from: 'OldCat', to: 'NewCat' }], removed: [], added: [] } },
    });

    expect(calls).toBe(2);
    expect(actionQueries.byId(first.id)?.category).toBe('OldCat');
    expect(actionQueries.byId(second.id)?.category).toBe('OldCat');
    expect(takeSystemErrors().length).toBeGreaterThan(0);
  });

  it('prompts: throwing mid-FEATURE_SETTINGS_UPDATED rolls back earlier prompt renames', async () => {
    const first = promptCommands.create({ label: 'P1', templateFn: 'return "1"', category: 'OldCat' });
    const second = promptCommands.create({ label: 'P2', templateFn: 'return "2"', category: 'OldCat' });
    const app = await startApp({ systems: ['prompts'] });

    setTestWriteUnitEnforcement(true);
    const realUpdate = promptCommands.update;
    let calls = 0;
    vi.spyOn(promptCommands, 'update').mockImplementation((...args) => {
      calls++;
      if (calls === 2) throw new Error('simulated failure on second prompt');
      return realUpdate(...args);
    });

    await app.send('prompts', {
      type: 'FEATURE_SETTINGS_UPDATED',
      settings: { categories: [{ name: 'NewCat' }] },
      changes: { categories: { renames: [{ from: 'OldCat', to: 'NewCat' }], removed: [], added: [] } },
    });

    expect(calls).toBe(2);
    expect(promptQueries.byId(first.id)?.category).toBe('OldCat');
    expect(promptQueries.byId(second.id)?.category).toBe('OldCat');
    expect(takeSystemErrors().length).toBeGreaterThan(0);
  });
});
