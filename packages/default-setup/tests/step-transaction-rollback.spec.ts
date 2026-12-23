import { afterEach, describe, expect, it, vi } from 'vitest';
import { startApp, takeSystemErrors } from '@apackdev/testing/harness';
import { setTestWriteUnitEnforcement } from '@apackdev/sdk/testing';
import { WROTE_OUTSIDE_A_STEP, WriteOutsideUnitError } from '@apackdev/sdk/ears';
import { documentRepository } from '@apackdev/sdk/repositories';
import { query } from '#generated/ears.ts';
import { noteCommands, noteQueries } from '../src/features/notes/be/repository/index.ts';
import { threadCommands, chatCommands } from '../src/features/threads/be/repository/index.ts';
import { actionCommands, actionQueries } from '../src/features/actions/be/repository/index.ts';
import { promptCommands, promptQueries } from '../src/features/prompts/be/repository/index.ts';
import { libraryCommands, libraryQueries } from '../src/features/library/be/repository/index.ts';
import { state } from '#generated/state.ts';
import { libraryService } from '#features/library/be/services/library.ts';

afterEach(() => {
  setTestWriteUnitEnforcement(false);
  vi.restoreAllMocks();
});

describe('multi-row step transaction rollback across default-setup systems', () => {
  it('notes: throwing mid-CREATE_NOTE rolls back the created child note', async () => {
    const parent = noteCommands.create({ title: 'Parent', content: 'body' });
    const app = await startApp({ systems: ['notes'] });

    setTestWriteUnitEnforcement(true);
    vi.spyOn(noteCommands, 'update').mockImplementation(() => {
      throw new Error('simulated failure updating parent link');
    });

    const outcome = await app.ask('notes', {
      type: 'CREATE_NOTE',
      title: 'Child',
      parentId: parent.id,
    });

    expect(outcome.ok).toBe(false);
    // Child note created before the throw must be rolled back completely.
    expect(noteQueries.all().map((n) => n.title)).toEqual(['Parent']);
    expect(noteQueries.byId(parent.id)?.content).toBe('body');
    takeSystemErrors();
  });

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

    const outcome = await app.ask('threads', {
      type: 'FORK_THREAD',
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
            noteCommands.create({ title: 'ShouldRollBack', content: 'ephemeral' });
            broadcast('threads', { type: 'SHOW_THREAD', threadId: source.id });
            throw new Error('simulated failure after queued broadcast');
          },
        },
      }),
    );

    try {
      app.stateSystem.send(probe, { type: 'WRITE_BROADCAST_AND_THROW' });
      await app.settle();

      expect(noteQueries.all().map((n) => n.title)).toEqual([]);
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

  it('library: throwing mid-DELETE_ITEMS rolls back earlier document deletions and enforces step writes', async () => {
    const doc1 = libraryCommands.createDocument('Doc 1', [{ type: 'text', text: 'one' }], []);
    const doc2 = libraryCommands.createDocument('Doc 2', [{ type: 'text', text: 'two' }], []);
    const app = await startApp({ systems: ['library'] });

    setTestWriteUnitEnforcement(true);

    // Direct bare write outside a step is refused when write-unit enforcement is active.
    let bareError: unknown;
    try {
      libraryCommands.deleteDocument(doc1.id);
    } catch (error) {
      bareError = error;
    }
    expect(bareError).toBeInstanceOf(WriteOutsideUnitError);
    expect((bareError as WriteOutsideUnitError).code).toBe(WROTE_OUTSIDE_A_STEP);

    const realRemove = documentRepository.remove.bind(documentRepository);
    let calls = 0;
    vi.spyOn(documentRepository, 'remove').mockImplementation((...args) => {
      calls++;
      if (calls === 2) throw new Error('simulated failure deleting second document');
      return realRemove(...args);
    });

    const outcome = await app.ask('library', {
      type: 'DELETE_ITEMS',
      ids: [doc1.id, doc2.id],
    });

    expect(outcome.ok).toBe(false);
    expect(calls).toBe(2);
    expect(libraryQueries.findDocument(doc1.id)).toBeDefined();
    expect(libraryQueries.findDocument(doc2.id)).toBeDefined();
    takeSystemErrors();
  });

  it('libraryService Category B methods run inside explicit transact() units under bare-write enforcement', async () => {
    setTestWriteUnitEnforcement(true);
    const folder = await libraryService.createFolder({ name: 'Folder A' });
    const doc = await libraryService.create({ name: 'Doc A', content: 'hello', parentId: folder.id });
    await libraryService.update({ id: doc.id, content: 'updated' });
    await libraryService.rename(doc.id, 'Doc B');
    await libraryService.move([doc.id], null);
    expect(libraryQueries.findDocument(doc.id)?.name).toBe('Doc B');
    await libraryService.remove([doc.id, folder.id]);
    expect(libraryQueries.findDocument(doc.id)).toBeNull();
  });
});
