// Each ask that keeps the panel busy is ended by its own answer: a blame that fails says nothing about a push still
// running. What git refused last is shown, whichever ask it answers. A status that is read clears only a failure of the
// kind a status read reports, never a write's.
import { expect, it, vi } from 'vitest';
import { isWorking } from '#features/code/fe/features/commit/worktrees.ts';
import { startCommit, statusOf, type CommitHarness } from './_support/commit.ts';

it('ends a running push only on its own failure, not on a failed blame', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 1 });
  h.latestAsk('push').tell({ during: 'push', stage: 'Writing objects', percent: 42 });
  await vi.waitFor(() => expect(h.open().data.progress).toEqual({ during: 'push', stage: 'Writing objects', percent: 42 }));
  h.send({ type: 'commit.SHOW_BLAME', path: 'a.txt' });

  await h.latestAsk('readBlame').refuse('no such path in HEAD', { kind: 'git' });

  expect(h.part('remotes').pending.push, 'the push goes on').toBe(true);
  expect(h.open().data, 'the blame is let go of').toMatchObject({
    blame: null,
    progress: { during: 'push' },
    failure: { message: 'no such path in HEAD' },
  });

  await h.latestAsk('push').refuse('Failed to push', { kind: 'git' });
  expect(h.part('remotes').pending.push).toBe(false);
  expect(h.open().data).toMatchObject({ progress: null, failure: { message: 'Failed to push' } });
});

it('shows a failure of another ask, and ends nothing else with it', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 1 });
  h.tell('stashes', { type: 'DROP', index: 0 });

  await h.latestAsk('dropStash').refuse('something else failed', { kind: 'git' });

  expect(h.part('remotes').pending.push).toBe(true);
  expect(h.open().data.failure?.message).toBe('something else failed');
});

const BUSY: [string, (h: CommitHarness) => void, string, (h: CommitHarness) => boolean][] = [
  ['a stash', (h) => h.tell('stashes', { type: 'STASH' }), 'stash', (h) => h.part('stashes').pending.stash],
  [
    'a worktree added',
    (h) => h.tell('worktrees', { type: 'ADD', path: '/work/two', branch: 'two' }),
    'addWorktree',
    (h) => isWorking(h.part('worktrees')),
  ],
  [
    'a worktree switch',
    (h) => h.tell('worktrees', { type: 'SWITCH_TO', path: '/work/two' }),
    'switchWorktree',
    (h) => isWorking(h.part('worktrees')),
  ],
  ['speeding the status up', (h) => h.send({ type: 'commit.SPEED_UP_STATUS' }), 'speedUpStatus', (h) => h.open().pending.speedUp],
  ['a checkout', (h) => h.tell('remotes', { type: 'CHECKOUT', branch: 'two' }), 'checkout', (h) => h.part('remotes').pending.checkout],
  [
    'a message being written',
    (h) => h.tell('composer', { type: 'GENERATE' }),
    'generateMessage',
    (h) => h.part('composer').pending.generate,
  ],
];

it.each(BUSY)('is no longer busy with %s once it fails', async (_what, start, ask, isBusy) => {
  const h = startCommit();
  start(h);
  expect(isBusy(h)).toBe(true);

  await h.latestAsk(ask).refuse('git refused', { kind: 'git' });

  expect(isBusy(h)).toBe(false);
  expect(h.open().data.failure?.message).toBe('git refused');
});

it("stops reading a commit's message to reword it once the read fails", async () => {
  const h = startCommit();
  h.tell('history', { type: 'START_REWORD', hash: 'abc123' });

  await h.latestAsk('readCommitMessage').refuse('bad object abc123', { kind: 'git' });

  expect(h.part('history').data.rewording).toBeNull();
});

it('is no longer busy with a worktree switch once the backend says it switched', async () => {
  const h = startCommit();
  h.tell('worktrees', { type: 'SWITCH_TO', path: '/work/two' });

  await h.latestAsk('switchWorktree').answer(undefined);

  expect(isWorking(h.part('worktrees'))).toBe(false);
});

it('leaves what is done with a worktree for what is asked of another', async () => {
  const h = startCommit();
  h.tell('worktrees', { type: 'ADD', path: '/work/two', branch: 'two' });
  const adding = h.latestAsk('addWorktree');

  h.tell('worktrees', { type: 'REMOVE', path: '/work/two' });
  expect(adding.stopped).toBe(true);
  expect(h.part('worktrees').pending).toMatchObject({ add: false, remove: true });

  await h.latestAsk('removeWorktree').answer(undefined);
  expect(isWorking(h.part('worktrees'))).toBe(false);
});

it("keeps a failed push's error, and what can be done about it, through a status read", async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 1 });
  const signIn = { host: 'github.com', kind: 'github' } as const;
  await h.latestAsk('push').refuse('the remote asked for a sign-in', { kind: 'git', code: 'authentication', during: 'push', signIn });

  await h.refresh().answer(statusOf());

  expect(h.open().data.failure).toMatchObject({ message: 'the remote asked for a sign-in', during: 'push', signIn });
});

it("clears the status read's own failure once a status is read", async () => {
  const h = startCommit();
  await h.refresh().refuse("This folder isn't a Git repository", { kind: 'git' });
  expect(h.open().data.failure?.message).toBe("This folder isn't a Git repository");
  expect(h.open().data.isStatusAwaited, 'no longer shown as being read').toBe(false);

  await h.refresh().answer(statusOf());

  expect(h.open().data.failure).toBeNull();
});

it('clears a refusal of the kind a status read reports, whichever ask it answered, once a status is read', async () => {
  const h = startCommit();
  h.tell('stashes', { type: 'STASH' });
  await h.latestAsk('stash').refuse('Not trusted.', { kind: 'git', code: 'untrusted' });

  await h.refresh().answer(statusOf());

  expect(h.open().data.failure).toBeNull();
});
