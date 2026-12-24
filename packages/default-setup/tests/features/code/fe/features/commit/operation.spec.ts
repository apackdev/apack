// Git can be stopped in the middle of a merge, a rebase, a cherry-pick or a revert. The commit panel has git carry on
// with it, skip a commit or give it up, and is busy with that until git has answered.
import { expect, it } from 'vitest';
import { startCommit, statusOf } from './_support/commit.ts';

const MERGE = { kind: 'merge', subject: 'side' } as const;

it('has git move on what it is in the middle of, and is busy with that until git answers', async () => {
  const h = startCommit();

  h.tell('remotes', { type: 'MOVE_OPERATION', move: 'continue' });
  expect(h.latestAsk('moveOperation').event).toEqual({ type: 'moveOperation', directory: '/work/one', move: 'continue' });
  expect(h.part('remotes').pending.moveOperation).toBe(true);

  await h.latestAsk('moveOperation').answer(undefined);
  expect(h.part('remotes').pending.moveOperation).toBe(false);
});

it('says why when git could not, and is no longer busy', async () => {
  const h = startCommit();
  await h.refresh().answer(statusOf({ operation: MERGE }));
  h.tell('remotes', { type: 'MOVE_OPERATION', move: 'continue' });

  await h.latestAsk('moveOperation').refuse('you have unmerged files', { kind: 'git' });

  expect(h.part('remotes').pending.moveOperation).toBe(false);
  expect(h.open().data).toMatchObject({ failure: { message: 'you have unmerged files' }, status: { operation: MERGE } });
});

it('lets go of what failed before as it starts a merge, and reads the log again once that is made', async () => {
  const h = startCommit();
  h.tell('stashes', { type: 'STASH' });
  await h.latestAsk('stash').refuse('something else failed', { kind: 'git' });

  h.tell('remotes', { type: 'START_OPERATION', kind: 'merge', target: 'side' });
  expect(h.open().data.failure).toBeNull();
  const reads = h.asksOf('readHistory').length;
  await h.latestAsk('startOperation').answer({});
  expect(h.asksOf('readHistory')).toHaveLength(reads + 1);
});
