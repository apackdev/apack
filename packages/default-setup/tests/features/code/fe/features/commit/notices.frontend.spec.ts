// What the panel says of the checkout over its changes: what isn't up to date and why, what was done and can be taken back,
// what git is in the middle of, and why it did not do what it was asked, each with what can be done about it.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { button } from '../../../../../_support/page.ts';
import { byTestId, pressButton, said, saidBy } from '../../_support/on-screen.ts';
import { openPanel } from './_support/panel.ts';

const SETTLE_ONE = '1 file has conflicts. Resolve them, then continue.';

it.each([
  ['is not watched', { watching: false }, 'Live updates are off for this repository.'],
  ['is watched, and changes turn up that the watch never told of', { watchSilent: true } as const, "Live updates aren't working"],
])('says that it may be behind where the checkout %s, and nothing of it otherwise', async (_what, status, words) => {
  const h = await openPanel({ status });
  expect(saidBy('watch-notice')).toContain(words);
  expect(saidBy('watch-notice')).toContain('click “Refresh”');

  await h.reread({});
  expect(saidBy('watch-notice')).toBeUndefined();
});

it('says that a status took long, with what of git would make it faster, and turns that on when asked', async () => {
  const slowStatus = { ms: 2345, budgetMs: 1000, fileMonitor: false, fileMonitorAvailable: true, untrackedCache: false };
  const h = await openPanel({ status: { slowStatus } });
  expect(saidBy('slow-status')).toContain('took 2.3 s');
  expect(saidBy('slow-status')).toContain('by watching the files for changes and caching untracked files.');

  await h.reread({ slowStatus: { ...slowStatus, fileMonitorAvailable: false } });
  expect(saidBy('slow-status'), 'git has no monitor here').toContain('by caching untracked files.');

  await pressButton('Turn on');
  await h.answer('speedUpStatus');
  expect(saidBy('slow-status')).toBeUndefined();
});

it('says that fetching has stopped for want of a sign-in, and what can be done about that', async () => {
  const h = await openPanel({ status: { fetchSuspended: true, signIn: { host: 'git.example.com', kind: 'ssh' } } });
  expect(said()).toContain('Automatic fetching is off');
  expect(saidBy('sign-in-help')).toContain("git.example.com didn't accept your SSH key");

  await h.reread({});
  expect(said()).not.toContain('Automatic fetching is off');
});

it('lets another of several repositories under the folder be chosen, whatever went wrong in this one', async () => {
  const h = await openPanel();
  await h.answer('findRepositories', { repositories: [{ path: '/work/repo', relative: '', kind: 'top' }] });
  expect(byTestId('repository-picker'), 'there is one').toBeNull();

  h.tell('commit', { type: 'CODE_STARTED', directory: '/work/repo', openedDirectory: '/work/repo' });
  await h.answer('findRepositories', {
    repositories: [
      { path: '/work/repo', relative: '', kind: 'top' },
      { path: '/work/repo/vendor/lib', relative: 'vendor/lib', kind: 'submodule' },
    ],
  });
  await h.refuse('readStatus', 'fatal: the index is damaged');
  const picker = byTestId('repository-picker')!;
  expect(picker.textContent).toContain('This folder');
});

it('offers to take back the last write that can be, until that is dismissed', async () => {
  const h = await openPanel();
  h.tell('commit', { type: 'UNDOABLE_WRITTEN', after: { undoable: { id: 'u1', summary: 'Commit abc1234' } } });
  await settle();
  expect(saidBy('write-undo')).toContain('Last action: Commit abc1234');

  await pressButton('Undo');
  expect(h.asked()).toContain('undoLast');
  expect(button('Undo').getAttribute('aria-busy')).toBe('true');
  await h.refuse('undoLast', 'It is no longer the last one', { kind: 'git' });
  await pressButton('Dismiss');
  await pressButton('Dismiss');
  expect(saidBy('write-undo')).toBeUndefined();
});

it('offers to put back what was discarded, saying what was too large to keep, and then what it left alone', async () => {
  const h = await openPanel({ status: { files: [{ path: 'a.ts', status: 'modified', staged: false }] }, confirm: true });
  await pressButton('Discard changes…');
  await h.answer('previewDiscard', []);
  await h.answer('discard', { id: 'd1', notKept: ['big.bin'] });
  expect(saidBy('discard-undo')).toContain('Discarded a.ts. A copy is kept for 14 days. One file was too large to keep a copy of.');

  await pressButton('Undo');
  await h.answer('restoreDiscarded', { restored: [], left: ['a.ts'] });
  expect(saidBy('discard-undo')).toBeUndefined();
  expect(saidBy('discard-left')).toContain('except a.ts, which has changed since');
  await pressButton('Dismiss');
  expect(saidBy('discard-left')).toBeUndefined();
});

it('says what git is in the middle of, and carries on with it once nothing is in conflict', async () => {
  const operation = { kind: 'rebase' as const, subject: 'main', branch: 'topic', step: 2, steps: 5 };
  const h = await openPanel({ status: { operation, files: [{ path: 'a.ts', status: 'unmerged', staged: false }] } });
  expect(saidBy('repository-operation')).toContain('Rebasing topic onto main (commit 2 of 5)');
  expect(saidBy('repository-operation')).toContain(SETTLE_ONE);
  expect(button('Continue').disabled).toBe(true);

  await h.reread({ operation });
  await pressButton('Continue');
  expect(h.latestAsk('moveOperation').event).toMatchObject({ move: 'continue' });
  expect([button('Skip commit').disabled, button('Abort…').disabled], 'one move at a time').toEqual([true, true]);
  await h.refuse('moveOperation', 'The rebase stopped again');
  expect(saidBy('repository-operation'), 'it is still in the middle of it, whatever else went wrong').toContain('Rebasing topic');

  await h.reread({ operation: { kind: 'merge', subject: 'side' } });
  expect(saidBy('repository-operation')).toContain('Merging side into main');
  expect(said(), 'a merge has no commits to leave out').not.toContain('Skip commit');
});

it.each([
  [true, ['abort']],
  [false, []],
])('gives up what git is in the middle of only once the person says so: %s', async (confirm, moves) => {
  const h = await openPanel({ status: { operation: { kind: 'merge', subject: 'side' } }, confirm });
  await pressButton('Abort…');
  expect(h.prompts.confirmations).toMatchObject([{ title: 'Abort the merge?', danger: true }]);
  expect(h.asksOf('moveOperation').map(({ event }) => event.move)).toEqual(moves);
});

it('says why git did not do something, with what a hook wrote, until that is dismissed, and nothing beside it that may be past', async () => {
  const h = await openPanel({ status: { watching: false, files: [{ path: 'a.ts', status: 'modified', staged: false }] } });
  await pressButton('Stage');
  await h.refuse('stage', 'The pre-commit hook failed (exit code 1).', {
    code: 'hook-refused',
    hook: { name: 'pre-commit', exitCode: 1, output: 'lint: 2 problems' },
  });

  expect(saidBy('git-failure')).toContain('The pre-commit hook failed (exit code 1).');
  expect(saidBy('hook-output')).toBe('lint: 2 problems');
  expect(saidBy('watch-notice')).toBeUndefined();

  await pressButton('Dismiss');
  expect([saidBy('git-failure'), typeof saidBy('watch-notice')]).toEqual([undefined, 'string']);
});

it('asks whether a repository that has git run programs is trusted, without the refusal beneath it', async () => {
  const h = await openPanel();
  const refusal = 'This repository has hooks that make git run programs.';
  await pressButton('Refresh');
  await h.refuse('readStatus', refusal, {
    code: 'untrusted',
    trust: { repository: '/work/repo/.git', asks: [{ kind: 'hook', name: 'pre-commit', file: '/work/repo/.git/hooks/pre-commit' }] },
  });
  expect(saidBy('trust-request')).toContain("hooks that make Git run programs, so Git hasn't run here yet.");
  expect(saidBy('trust-request')).toContain('hook pre-commit');
  expect(byTestId('git-failure')).toBeNull();

  await pressButton('Trust this repository');
  expect(h.latestAsk('trustRepository').event).toMatchObject({ repository: '/work/repo/.git' });
  await h.answer('trustRepository');
  expect(byTestId('trust-request')).toBeNull();
});

it('asks whether a repository another user owns is trusted, naming it', async () => {
  const h = await openPanel();
  await pressButton('Refresh');
  await h.refuse('readStatus', 'dubious ownership', { code: 'unsafe-ownership', ownership: { directory: '/mnt/shared/repo' } });
  expect(saidBy('ownership-request')).toContain('/mnt/shared/repo');

  await pressButton('Trust this repository');
  expect(h.asked()).toContain('trustOwnership');
});

it('runs again what GitHub refused once the app is signed in to it, and offers that again where it is refused then too', async () => {
  const h = await openPanel({ status: { commitsAhead: 1 } });
  const refused = () =>
    h.refuse('push', 'Push failed: access denied', {
      code: 'authentication',
      during: 'push',
      signIn: { host: 'github.com', kind: 'github' },
    });
  h.tellPart('remotes', { type: 'PUSH', commits: 1 });
  await refused();
  expect(saidBy('sign-in-help')).toContain("Git isn't signed in to github.com");

  await h.answer('readAccount', { login: 'someone', scopes: [] });
  await h.answer('setUpSignIn');
  expect(h.asksOf('push')).toHaveLength(2);
  expect(byTestId('git-failure'), 'it is asked again').toBeNull();

  await refused();
  expect(saidBy('sign-in-help')).toContain("GitHub didn't accept apack's sign-in as someone");
  await pressButton('Try again');
  await h.answer('setUpSignIn');
  expect(h.asksOf('push')).toHaveLength(3);
});

it('leads to the settings where there is no git to run', async () => {
  const h = await openPanel();
  await pressButton('Refresh');
  await h.refuse('readStatus', 'Git was not found.', { code: 'git-not-found' });
  button('Open settings');
});

it('says that a folder is no repository, in place of everything that needs one', async () => {
  const h = await openPanel();
  await pressButton('Refresh');
  await h.refuse('readStatus', 'fatal: not a git repository', { code: 'not-a-repository' });
  expect(said()).toContain('No Git repository');
  expect(document.querySelector('textarea')).toBeNull();
});
