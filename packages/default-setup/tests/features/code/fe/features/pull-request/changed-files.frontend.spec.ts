// The files a pull request changes, as a tree: what a press on one opens, which one is looked at, and which folders are
// closed.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { buttonOf, choose, menuOf, pressButton, row, rows, said } from '../../_support/on-screen.ts';
import { openPanel } from './_support/panel.ts';
import { detailsOf, fileOf, prOf } from './_support/pull-requests.ts';

const FILES = 'Changed files';
const CHANGED = [fileOf('src/a/new.ts', 'added'), fileOf('src/a/old.ts', 'deleted'), fileOf('src/b.ts'), fileOf('readme.md')];
const PR = prOf(5, { baseRefName: 'develop' });

it('has the folders first, each with how many are in it, and all of them open', async () => {
  await openPanel({ pr: PR, files: CHANGED });
  expect(rows(FILES)).toEqual(['src', 'a', 'new.ts', 'old.ts', 'b.ts', 'readme.md']);
  expect(row(FILES, 'src').textContent).toContain('3');
  const letters = ['new.ts', 'old.ts', 'b.ts'].map((name) => row(FILES, name).querySelector('[role="img"]')?.getAttribute('aria-label'));
  expect(letters).toEqual(['Added', 'Deleted', 'Modified']);
});

it('folds one folder, or all of them, and opens one that is new among those that are folded', async () => {
  const panel = await openPanel({ pr: PR, files: CHANGED });
  row(FILES, 'a').click();
  await settle();
  expect(rows(FILES)).toEqual(['src', 'a', 'b.ts', 'readme.md']);

  await pressButton('Collapse all folders');
  expect(rows(FILES)).toEqual(['src', 'readme.md']);
  await menuOf(FILES, 'src');
  await choose('Expand all folders');
  expect(rows(FILES)).toHaveLength(6);

  await pressButton('Collapse all folders');
  await pressButton('Refresh');
  await panel.answer('readDetails', detailsOf(PR));
  await panel.answer('readBranchDiff', [...CHANGED, fileOf('docs/guide.md')]);
  expect(rows(FILES)).toEqual(['docs', 'guide.md', 'src', 'readme.md']);
});

it('opens the change of a file in a tab, and marks the one whose tab is in front', async () => {
  const panel = await openPanel({ pr: PR, files: CHANGED });
  row(FILES, 'b.ts').click();
  await settle();
  expect(panel.data().tabs.tabs).toMatchObject([{ kind: 'pull-request', path: 'src/b.ts', baseBranch: 'develop', prNumber: 5 }]);
  expect(row(FILES, 'b.ts').getAttribute('aria-selected')).toBe('true');

  // The same file against another branch is another change
  await panel.pick(prOf(6));
  await panel.answer('readBranchDiff', CHANGED);
  expect(row(FILES, 'b.ts').getAttribute('aria-selected')).toBe('false');
});

it('opens the change of a renamed file from where that was', async () => {
  const panel = await openPanel({ pr: PR, files: [{ ...fileOf('src/now.ts', 'renamed'), originalPath: 'src/before.ts' }] });
  row(FILES, 'now.ts').click();
  await settle();
  expect(panel.data().tabs.tabs).toMatchObject([{ path: 'src/now.ts', originalPath: 'src/before.ts' }]);
  expect(row(FILES, 'now.ts').getAttribute('aria-selected')).toBe('true');
});

it('opens the file itself, but for one that what is checked out has deleted', async () => {
  const panel = await openPanel({ pr: PR, files: CHANGED });
  expect(await menuOf(FILES, 'old.ts')).toEqual(['Copy path', 'Copy relative path']);
  expect(() => buttonOf(FILES, 'old.ts', 'Open file')).toThrow();

  buttonOf(FILES, 'b.ts', 'Open file').click();
  await settle();
  expect(panel.latestAsk('resolvePath').event).toMatchObject({ path: 'src/b.ts', checkoutOf: '/work/repo' });
});

it('still has a file that only a pull request which is not checked out deletes', async () => {
  await openPanel({ pr: PR, files: CHANGED, status: { branch: 'another' } });
  expect(await menuOf(FILES, 'old.ts')).toEqual(['Open file', 'Copy path', 'Copy relative path']);
});

it('says what it was compared with where nothing differs', async () => {
  await openPanel({ pr: PR });
  expect(said()).toContain('No changes');
  expect(said()).toContain('Compared with develop');
});
