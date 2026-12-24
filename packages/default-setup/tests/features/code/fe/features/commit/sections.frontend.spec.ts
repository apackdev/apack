// What the panel has under the changes: the log, the stashes and the worktrees, each folded until it is opened, with what
// can be done with one of them. Which of the three are there is chosen in a menu.
import { expect, it } from 'vitest';
import { byRole, settle } from '@apackdev/sdk/testing/fe';
import type { StashEntry, WorktreeEntry } from '@apackdev/git';
import { button, focused, input, press, pressMenuKey } from '../../../../../_support/page.ts';
import { changeOf } from './_support/commit.ts';
import { buttonOf, byTestId, choose, menuOf, pressButton, row, rows, said, saidBy, writeIn } from '../../_support/on-screen.ts';
import { REPOSITORY } from '../../_support/panel.ts';
import { commitOf, openPanel } from './_support/panel.ts';

const stash = (index: number, message: string): StashEntry => ({
  index,
  ref: `stash@{${index}}`,
  message,
  date: '2026-11-14T00:00:00Z',
});
const worktree = (path: string, branch: string, more: Partial<WorktreeEntry> = {}): WorktreeEntry => ({
  path,
  branch,
  head: 'abc',
  isBare: false,
  isCurrent: false,
  isMain: false,
  isLocked: false,
  ...more,
});

const LOG = [
  { ...commitOf('bbbbbbb2', 'aaaaaaa1'), refs: ['HEAD -> main'] },
  commitOf('aaaaaaa1', '0000000f'),
  commitOf('ccccccc3', 'aaaaaaa1'),
];

async function openLog(given: Parameters<typeof openPanel>[0] = {}, answer: object = { commits: LOG }) {
  const h = await openPanel(given);
  await h.answer('readHistory', answer);
  await pressButton('Commits');
  return h;
}

it('offers of a commit only what git can do with it, and more of one that is in what is checked out', async () => {
  await openLog();
  expect(rows('Commits')).toEqual(['commit bbbbbbb2', 'commit aaaaaaa1', 'commit ccccccc3']);

  const ANEW = ['Reword this commit…', 'Squash into the previous commit, keeping its message', 'Drop this commit'];
  const ELSEWHERE = 'Cherry-pick this commit';
  expect(await menuOf('Commits', 'commit aaaaaaa1')).toEqual(expect.arrayContaining(ANEW));
  await press('Escape');
  await settle();
  const offered = await menuOf('Commits', 'commit ccccccc3');
  expect(offered).toContain(ELSEWHERE);
  expect(offered).not.toEqual(expect.arrayContaining(['Reword this commit…']));
});

it('resets to a commit only once that is confirmed, and shows it busy until it is answered', async () => {
  const h = await openLog({ confirm: true });
  buttonOf('Commits', 'commit aaaaaaa1', 'Reset to this commit…').click();
  expect(h.asked(), 'asked first').not.toContain('resetToCommit');
  await settle();
  expect(h.prompts.confirmations[0]!.text).toContain('Undo moves the branch back');
  expect(h.latestAsk('resetToCommit').event).toMatchObject({ hash: 'aaaaaaa1' });
  const reset = () => buttonOf('Commits', 'commit aaaaaaa1', 'Reset to this commit…');
  expect(reset().getAttribute('aria-busy')).toBe('true');

  await h.refuse('resetToCommit', 'refused');
  expect(reset().getAttribute('aria-busy'), 'refused: no longer busy').toBeNull();
});

it('says of a revert that it can be taken back, and reverts nothing where the person refuses', async () => {
  const h = await openLog();
  buttonOf('Commits', 'commit aaaaaaa1', 'Revert this commit…').click();
  await settle();
  expect(h.prompts.confirmations[0]!.text).toContain('To bring the changes back, revert the new commit.');
  expect(h.prompts.confirmations[0]!.text).not.toContain("can't be undone");
  expect(h.asked()).not.toContain('revertCommit');
});

it('rewords a commit from its message in full, and keeps what was written where git refuses it', async () => {
  const h = await openLog();
  buttonOf('Commits', 'commit bbbbbbb2', 'Reword this commit…').click();
  await settle();
  await h.answer('readCommitMessage', 'Subject\n\nAnd why');
  const message = () => byTestId('reword-message') as HTMLTextAreaElement;
  expect(message().value).toBe('Subject\n\nAnd why');

  await writeIn(message(), 'Better subject');
  await pressButton('Reword');
  expect(h.latestAsk('rewriteCommit').event).toMatchObject({ hash: 'bbbbbbb2', action: 'reword', message: 'Better subject' });
  await h.refuse('rewriteCommit', 'You have changes that are not committed.');
  expect(message().value).toBe('Better subject');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('You have changes that are not committed.');

  await pressButton('Reword');
  await h.answer('rewriteCommit', {});
  expect(byTestId('reword-message')).toBeNull();
});

it('tags a commit with the name the person writes, and copies the hash of one', async () => {
  const h = await openLog({ ask: 'v2' });
  buttonOf('Commits', 'commit aaaaaaa1', 'Tag this commit…').click();
  await settle();
  expect(h.latestAsk('createTag').event).toMatchObject({ name: 'v2', commit: 'aaaaaaa1' });

  buttonOf('Commits', 'commit aaaaaaa1', 'Copy commit hash').click();
  expect(h.written.mock.calls).toEqual([['aaaaaaa1']]);
});

it('opens to the history of a file asked for elsewhere, until all of it is asked for again', async () => {
  const h = await openPanel();
  await h.answer('readHistory', { commits: LOG });
  expect(rows('Commits')).toEqual([]);

  h.tellPart('history', { type: 'SHOW_FILE', path: 'src/a.ts' });
  await h.answer('readHistory', { commits: [LOG[1]] });
  expect(rows('Commits')).toEqual(['commit aaaaaaa1']);
  expect(saidBy('file-history')).toContain('History of src/a.ts');

  await pressButton('Show all commits');
  await h.answer('readHistory', { commits: LOG, cursor: 'more' });
  expect(saidBy('file-history')).toBeUndefined();
  await pressButton('Show more');
  expect(h.latestAsk('readHistory').event).toMatchObject({ cursor: 'more' });
});

it('finds commits by their words, author, hash or branch, in a box that Escape empties first and then puts away', async () => {
  const h = await openPanel();
  await h.answer('readHistory', { commits: LOG });
  await pressButton('Search commits');
  expect(focused(), 'which opens it').toBe('Search commits');
  const find = async (text: string) => {
    await writeIn(input('Search commits'), text);
    return rows('Commits');
  };
  expect(await find('CCCCCCC')).toEqual(['commit ccccccc3']);
  expect(await find('head -> main')).toEqual(['commit bbbbbbb2']);
  expect(button('Commits').parentElement!.textContent).toContain('1/3');
  expect(await find('nobody')).toEqual([]);
  expect(said()).toContain('Nothing matches “nobody”');

  await press('Escape');
  await settle();
  expect([input('Search commits').value, rows('Commits').length]).toEqual(['', 3]);
  await press('Escape');
  await settle();
  expect(document.querySelector('input[aria-label="Search commits"]')).toBeNull();
  expect(focused()).toBe('Search commits');
});

it('opens a stash to the files in it on a press, and applies it only from its own button', async () => {
  const h = await openPanel();
  await h.answer('readStashes', [stash(0, 'On main: wip on the parser'), stash(1, 'WIP on topic: abc1234 A subject')]);
  await pressButton('Stashes');
  expect(rows('Stashes')).toEqual(['wip on the parser', 'abc1234 A subject']);
  expect(row('Stashes', 'abc1234 A subject').textContent).toContain('stash@{1} · topic');

  row('Stashes', 'wip on the parser').click();
  await settle();
  await h.answer('readStashChanges', [{ path: 'src/a.ts', status: 'modified', added: 2, removed: 0, binary: false }]);
  expect(rows('Stashes')).toEqual(['wip on the parser', 'a.ts', 'abc1234 A subject']);
  expect(h.asked()).not.toContain('applyStash');

  buttonOf('Stashes', 'wip on the parser', 'Apply (keep the stash)').click();
  expect(h.latestAsk('applyStash').event).toMatchObject({ index: 0 });
  row('Stashes', 'wip on the parser').click();
  await settle();
  expect(rows('Stashes')).toHaveLength(2);
});

it('drops a stash, and clears them all, only once that is confirmed', async () => {
  const h = await openPanel({ confirm: false });
  await h.answer('readStashes', [stash(0, 'On main: wip')]);
  await pressButton('Stashes');
  buttonOf('Stashes', 'wip', 'Drop…').click();
  await settle();
  await pressButton('Drop all stashes…');

  expect(h.prompts.confirmations.map(({ title }) => title)).toEqual(['Drop this stash?', 'Drop all stashes?']);
  expect(h.asked()).not.toEqual(expect.arrayContaining(['dropStash']));
  expect(h.asked()).not.toEqual(expect.arrayContaining(['clearStashes']));
});

it('has the stashes as they were left, open and as high, once there is one again', async () => {
  const h = await openPanel();
  await h.answer('readStashes', [stash(0, 'On main: wip')]);
  await pressButton('Stashes');
  const edge = () => document.querySelector<HTMLElement>('[role="separator"][aria-label="Resize stashes"]')!;
  const height = () => row('Stashes', 'wip').closest<HTMLElement>('.overflow-y-auto')!.style.maxHeight;
  const before = height();
  edge().focus();
  await press('ArrowDown');
  const made = height();
  expect(made).not.toBe(before);

  const readAgain = async (list: StashEntry[]) => {
    h.send({ type: 'repository.CHANGED', directory: REPOSITORY, changed: changeOf({ stashes: true }) });
    await h.answer('readStashes', list);
  };
  await readAgain([]);
  expect([document.querySelector('section[aria-label="Stashes"]'), edge()]).toEqual([null, null]);
  await readAgain([stash(0, 'On main: wip')]);
  expect(height()).toBe(made);
});

it('draws the lanes between the commits of the whole history alone', async () => {
  const h = await openLog();
  const lanes = () => document.querySelectorAll('[data-testid="commit-lanes"]').length;
  expect(lanes()).toBe(3);
  await pressButton('Search commits');
  await writeIn(input('Search commits'), 'commit');
  expect([rows('Commits').length, lanes()], 'those found may stand apart').toEqual([3, 0]);

  h.tellPart('history', { type: 'SHOW_FILE', path: 'src/a.ts' });
  await h.answer('readHistory', { commits: LOG });
  await writeIn(input('Search commits'), '');
  expect([rows('Commits').length, lanes()], 'as those that changed one file do').toEqual([3, 0]);
});

/** The rows of the open menu, each with whether it is on */
const sections = () =>
  Object.fromEntries(
    [...document.querySelectorAll('[role="menuitemcheckbox"]')].map((one) => [one.textContent?.trim(), one.getAttribute('aria-checked')]),
  );

it('shows and hides one after another in a menu that stays, and keeps what was chosen for the window', async () => {
  const h = await openPanel();
  await h.answer('readHistory', { commits: LOG });
  button('Sections').focus();
  await press('Enter');
  await settle();
  expect(sections()).toEqual({ Commits: 'true', Stashes: 'true', Worktrees: 'false' });

  await choose('Commits');
  expect(sections()).toEqual({ Commits: 'false', Stashes: 'true', Worktrees: 'false' });
  expect(document.querySelector('section[aria-label="Commits"]')).toBeNull();
  await choose('Worktrees');
  expect(h.asked(), 'read as it comes to be shown').toContain('readWorktrees');
  await press('Escape');
  await settle();
  expect([sections(), focused()]).toEqual([{}, 'Sections']);

  const { startCode } = await import('../../_support/code-surface.ts');
  const next = await startCode();
  expect((next.child('commit') as ReturnType<typeof h.commit>).data.sections, 'also for the next window').toEqual(['stashes', 'worktrees']);
  next.stop();
});

it('has the same menu on each of its sections', async () => {
  const h = await openPanel();
  await h.answer('readHistory', { commits: LOG });
  button('Commits').focus();
  await pressMenuKey();
  await settle();
  expect(Object.keys(sections())).toEqual(['Commits', 'Stashes', 'Worktrees']);
});

/** Opens the worktrees, which are not shown until they are asked for */
async function openWorktrees(given: Parameters<typeof openPanel>[0] = {}) {
  localStorage.clear();
  const h = await openPanel(given);
  h.tell('commit', { type: 'commit.TOGGLE_SECTION', section: 'worktrees' });
  await settle();
  await h.answer('readWorktrees', [
    worktree('/work/repo', 'main', { isCurrent: true, isMain: true }),
    worktree('/work/topic', 'topic'),
    worktree('/work/held', 'held', { isLocked: true, lockedReason: 'on a drive' }),
    worktree('/work/tried', ''),
    worktree('/work/repo.git', '', { isBare: true }),
  ]);
  await pressButton('Worktrees');
  return h;
}

it('goes to another worktree, and removes one that is neither the main one nor locked once that is confirmed', async () => {
  const h = await openWorktrees({ confirm: true });
  expect(rows('Worktrees')).toEqual(['main', 'topic', 'held', 'Detached HEAD', 'Bare repository']);
  expect(await menuOf('Worktrees', 'held')).toEqual(['Switch to this worktree']);
  await choose('Switch to this worktree');
  expect(h.latestAsk('switchWorktree').event).toMatchObject({ path: '/work/held' });
  await h.answer('switchWorktree');

  buttonOf('Worktrees', 'topic', 'Remove worktree…').click();
  await settle();
  expect(h.prompts.confirmations[0]!.text).toContain("Git doesn't remove a worktree that has uncommitted changes.");
  expect(h.latestAsk('removeWorktree').event).toMatchObject({ path: '/work/topic' });
});

it('makes a worktree beside the folder that is open, under the name of its branch, unless another path is written', async () => {
  const h = await openWorktrees();
  await pressButton('Add worktree…');
  const field = (label: string) =>
    [...document.querySelectorAll('input')].find((one) => one.labels?.[0]?.textContent?.trim() === label) ?? null;
  const action = () =>
    [...byRole('dialog', 'Add worktree').querySelectorAll('button')].find((one) => one.textContent?.trim() === 'Add worktree')!;
  expect(action().disabled).toBe(true);
  await writeIn(field('Branch'), 'fix/slow');
  expect(field('Folder')?.value).toBe('/work/fix-slow');

  action().click();
  await settle();
  expect(h.latestAsk('addWorktree').event).toMatchObject({ path: '/work/fix-slow', branch: 'fix/slow', createBranch: true });
});
