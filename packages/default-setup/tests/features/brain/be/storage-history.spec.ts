import { expect, it, vi } from 'vitest';
import { afterCommit } from '@apackdev/sdk/ears';
import { testRunHistory } from '@apackdev/sdk/testing';
import { importFlows, startApp } from '@apackdev/testing/harness';
import { entry, keepAlive } from '../../../../src/extensions/steps/flow-helpers.ts';
import { query, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { threadCommands } from '../../../../src/features/threads/be/repository/index.ts';

it('starts the history nodes of a real Brain run inside its app transactions', async () => {
  importFlows({ Root: { root: true, tracks: [entry([keepAlive('waiting')])] } });
  // afterCommit runs inline outside an app unit. Probe the service call site before it writes to the other store.
  const inAppUnit = () => {
    let inline = false;
    afterCommit(() => {
      inline = true;
    });
    return !inline;
  };
  expect(inAppUnit()).toBe(false);
  expect(transact(inAppUnit)).toBe(true);
  const history = testRunHistory();
  const start = history.start.bind(history);
  let inside = 0;
  using starts = vi.spyOn(history, 'start').mockImplementation((node) => {
    if (inAppUnit()) inside++;
    return start(node);
  });
  const app = await startApp({ systems: ['brain'] });
  await app.connect();
  const [root] = history.findRuns();
  expect(root).toMatchObject({ status: 'active' });
  const tree = history.tree(root!.id)!;
  const steps = tree.children.flatMap((event) => event.children);
  expect(steps).toMatchObject([{ label: 'waiting', status: 'active', rootId: root!.id }]);
  expect(starts).toHaveBeenCalledTimes(1 + tree.children.length + steps.length);
  expect(inside).toBe(starts.mock.calls.length);
  await app.send('brain', { type: 'KILL_BRAIN' });
  expect(history.get(root!.id)?.status).toBe('stopped');
  expect(history.get(steps[0]!.id)?.status).toBe('stopped');
});

it('keeps the execution log when nested and outer application writes roll back', () => {
  const history = testRunHistory();
  const failure = new Error('app rollback');
  let threadId: IdOf | undefined;
  expect(() =>
    transact(() => {
      threadId = threadCommands.create({ topic: 'rolled back', instructions: '' }).id;
      const root = history.start({ kind: 'flow', label: 'attempt' });
      let innerId: IdOf | undefined;
      expect(() =>
        transact(() => {
          innerId = threadCommands.create({ topic: 'savepoint', instructions: '' }).id;
          const child = history.start({ kind: 'step', parentId: root.id, stepNodeType: 'action', label: 'failed step' });
          history.finish(child.id, 'failed');
          throw failure;
        }),
      ).toThrow(failure);
      if (!innerId) throw new Error('Savepoint write never ran');
      expect(query.ids([threadId, innerId]).ids()).toEqual([threadId]);
      expect(history.findChildren(root.id)).toMatchObject([{ rootId: root.id, status: 'failed' }]);
      history.finish(root.id, 'failed');
      throw failure;
    }),
  ).toThrow(failure);
  if (!threadId) throw new Error('App write never ran');
  expect(query.ids(threadId).ids()).toEqual([]);
  const [run] = history.findRuns();
  expect(history.tree(run!.id)).toMatchObject({ status: 'failed', children: [{ status: 'failed', rootId: run!.id }] });
});
