// The panel offers to stop a push only while one runs, and a stopped push is no failure: it leaves pushing, with
// nothing to show as an error, says it was stopped, and can be run again.
import { expect, it, vi } from 'vitest';
import { startCommit } from './_support/commit.ts';

it('stops the push running by no longer waiting on it, and stops nothing when none runs', () => {
  const h = startCommit();

  h.tell('remotes', { type: 'STOP_PUSH' });
  expect(h.asksOf('push')).toEqual([]);
  expect(h.prompts.notices).toEqual([]);

  h.tell('remotes', { type: 'PUSH', commits: 1 });
  h.tell('remotes', { type: 'STOP_PUSH' });
  expect(h.latestAsk('push').stopped, 'which ends git on the backend').toBe(true);
});

it('leaves pushing once the push is stopped, with no error to show, and starts over when asked to', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 1 });
  h.latestAsk('push').tell({ during: 'push', stage: 'Writing objects', percent: 42 });
  await vi.waitFor(() => expect(h.open().data.progress).toEqual({ during: 'push', stage: 'Writing objects', percent: 42 }));

  h.tell('remotes', { type: 'STOP_PUSH' });

  expect(h.part('remotes').pending.push).toBe(false);
  expect(h.open().data).toMatchObject({ failure: null, progress: null });
  expect(h.prompts.notices).toEqual([{ kind: 'info', title: 'Push stopped' }]);

  h.tell('remotes', { type: 'PUSH', commits: 1 });
  await h.latestAsk('push').answer(undefined);
  expect(h.asksOf('push')).toHaveLength(2);
  expect(h.prompts.notices.at(-1)).toEqual({ kind: 'success', title: 'Pushed 1 commit' });
});
