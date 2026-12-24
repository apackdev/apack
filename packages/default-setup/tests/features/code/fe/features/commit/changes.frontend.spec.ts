// The files git says are changed, as the panel lists them: by where their changes are, each with what can be done with it,
// from the buttons on its row or from its menu.
import { expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import type { GitStatusFile } from '@apackdev/git';
import { button, press, pressMenuKey } from '../../../../../_support/page.ts';
import { buttonOf, choose, menuOf, offered, pressButton, row, rows, said } from '../../_support/on-screen.ts';
import { openPanel } from './_support/panel.ts';

const file = (path: string, more: Partial<GitStatusFile> = {}): GitStatusFile => ({ path, status: 'modified', staged: false, ...more });

it('lists each file where its changes are, with what kind they are and how many lines', async () => {
  await openPanel({
    status: {
      files: [
        file('src/a.ts', { staged: true, status: 'renamed', originalPath: 'src/old.ts' }),
        file('src/b.ts', { status: 'unmerged', conflict: 'deleted-by-them' }),
        file('src/a.ts'),
      ],
      counts: [
        { path: 'src/a.ts', added: 3, removed: 1, binary: false, staged: true },
        { path: 'src/a.ts', added: 1, removed: 0, binary: false, staged: false },
      ],
    },
  });

  expect([rows('Staged changes'), rows('Merge changes'), rows('Changes')]).toEqual([['old.ts → a.ts'], ['b.ts'], ['a.ts']]);
  const saidOf = (list: string, name: string) => ({
    kind: row(list, name).querySelector('[role="img"]')?.getAttribute('aria-label'),
    lines: row(list, name).querySelector('[data-testid="line-count"]')?.textContent?.trim(),
  });
  expect(saidOf('Staged changes', 'old.ts → a.ts')).toEqual({ kind: 'Renamed', lines: '+3−1' });
  expect(saidOf('Changes', 'a.ts')).toEqual({ kind: 'Modified', lines: '+1' });
  expect(saidOf('Merge changes', 'b.ts').kind).toBe('In conflict: Modified here, deleted by the incoming side');
});

it('opens the change of a file that is pressed in a tab, and shows which is in front', async () => {
  const h = await openPanel({ status: { files: [file('a.ts'), file('b.ts', { staged: true })] } });
  const chosen = () => [...document.querySelectorAll('[role="treeitem"][aria-selected="true"]')].map((one) => one.id);
  expect(chosen()).toEqual([]);

  row('Changes', 'a.ts').click();
  await settle();
  expect(h.data().tabs.tabs).toMatchObject([{ kind: 'diff', path: 'a.ts', isStaged: false }]);
  expect(chosen()).toEqual([row('Changes', 'a.ts').id]);

  row('Staged changes', 'b.ts').click();
  await settle();
  expect(chosen(), 'the other is no longer in front').toEqual([row('Staged changes', 'b.ts').id]);
});

it('stages and unstages from the buttons on a row, or all at once', async () => {
  const h = await openPanel({ status: { files: [file('a.ts'), file('b.ts'), file('c.ts', { staged: true })] } });

  buttonOf('Changes', 'a.ts', 'Stage').click();
  await settle();
  expect(h.latestAsk('stage').event.paths).toEqual(['a.ts']);
  expect(rows('Staged changes'), 'at once, before git has answered').toEqual(['a.ts', 'c.ts']);
  expect(h.data().tabs.tabs, 'which opens nothing').toEqual([]);

  await pressButton('Stage all changes');
  expect(h.latestAsk('stage').event.paths).toEqual(['b.ts']);
  await pressButton('Unstage all');
  expect((h.latestAsk('unstage').event.paths as string[]).toSorted()).toEqual(['a.ts', 'b.ts', 'c.ts']);
});

it('offers in the menu of a row all that can be done with its file, which the keyboard opens too', async () => {
  const h = await openPanel({ status: { files: [file('a.ts'), file('gone.ts', { status: 'deleted' })] } });
  row('Changes', 'a.ts').closest<HTMLElement>('[role="tree"]')!.focus();
  await press('ArrowDown');
  await press('ArrowUp');
  await pressMenuKey();
  await settle();
  expect(offered()).toEqual(['Open file', 'Copy path', 'Copy relative path', 'Stage', 'Stash this file', 'Discard changes']);
  await choose('Stash this file');
  expect(h.latestAsk('stash').event).toMatchObject({ message: 'a.ts', paths: ['a.ts'] });

  expect(await menuOf('Changes', 'gone.ts'), 'there is no file to open').not.toContain('Open file');
});

it('discards every change git can be asked about by name, once the person knows what cannot be brought back', async () => {
  const unnamed = file('b\\377d', { status: 'untracked', nameNotText: true });
  const h = await openPanel({ status: { files: [file('b.ts'), file('c.ts'), unnamed] }, confirm: true });
  expect(row('Changes', 'b\\377d').textContent).toContain('name not text');

  await pressButton('Discard all changes');
  expect(h.latestAsk('previewDiscard').event.paths).toEqual(['b.ts', 'c.ts']);
  await h.answer('previewDiscard', ['b.ts']);

  expect(h.prompts.confirmations).toMatchObject([{ title: 'Discard changes', danger: true }]);
  expect(h.prompts.confirmations[0]!.text).toContain('• b.ts');
  expect(h.latestAsk('discard').event.paths).toEqual(['b.ts', 'c.ts']);
});

it('settles a conflict with one side or as it stands, and with our side everywhere only once that is confirmed', async () => {
  const files = [file('a.ts', { status: 'unmerged' }), file('b.ts', { status: 'unmerged' })];
  const h = await openPanel({ status: { files } });
  buttonOf('Merge changes', 'a.ts', 'Accept theirs').click();
  expect(h.latestAsk('resolveConflict').event).toMatchObject({ path: 'a.ts', strategy: 'theirs' });
  buttonOf('Merge changes', 'b.ts', 'Mark as resolved (stage as is)').click();
  expect(h.latestAsk('stage').event.paths).toEqual(['b.ts']);

  await pressButton('Accept all ours (HEAD)');
  expect(h.prompts.confirmations).toMatchObject([{ danger: true }]);
  expect(h.asked(), 'the person said no').not.toContain('resolveAllConflicts');
});

it('opens an untracked folder to the files in it, and says when those are not all', async () => {
  const h = await openPanel({ status: { files: [file('third-party/', { status: 'untracked', isDirectory: true })] } });
  row('Changes', 'third-party/').click();
  await settle();
  expect(h.data().tabs.tabs, 'a folder has no change to show').toEqual([]);
  await h.answer('readUntracked', { files: ['third-party/a.js', 'third-party/lib/b.js'], truncated: true });

  expect(rows('Changes')).toEqual(['third-party/', 'a.js', 'b.js']);
  expect(said()).toContain('third-party/ holds more files than are listed here');
  buttonOf('Changes', 'b.js', 'Stage').click();
  expect(h.latestAsk('stage').event.paths).toEqual(['third-party/lib/b.js']);

  row('Changes', 'third-party/').click();
  await settle();
  expect(rows('Changes')).toEqual(['third-party/']);
});

it('offers to update a submodule on another commit, one at a time, saying how far along it is, until it is answered', async () => {
  const submodule = (commit: boolean) => ({ submodule: { commit, modified: !commit, untracked: false } });
  const h = await openPanel({ status: { files: [file('lib', submodule(true)), file('vendor', submodule(false)), file('b.ts')] } });
  const update = 'Update submodule to the commit this repository records';
  expect([...document.querySelectorAll(`[aria-label="${update}"]`)], 'only the one that is on another commit').toHaveLength(1);

  buttonOf('Changes', 'lib', update).click();
  await settle();
  h.latestAsk('updateSubmodule').tell({ during: 'submodule', stage: 'Receiving objects', percent: 40 });
  const busy = await vi.waitFor(() => buttonOf('Changes', 'lib', 'Updating submodule Receiving objects 40%'));
  expect(busy.getAttribute('aria-busy')).toBe('true');
  busy.click();
  expect(h.asksOf('updateSubmodule').map(({ event }) => event.path)).toEqual(['lib']);

  await h.refuse('updateSubmodule', 'lib has local changes', { code: 'local-changes' });
  expect(said()).toContain('lib has local changes');
  buttonOf('Changes', 'lib', update).click();
  await settle();
  await h.answer('updateSubmodule');
  expect(buttonOf('Changes', 'lib', update).getAttribute('aria-busy')).toBeNull();
});

it('says that nothing was changed only of a checkout git has read', async () => {
  const h = await openPanel({ status: { files: [file('a.ts')] } });
  const CLEAN = 'No changes to commit';
  expect(said()).not.toContain(CLEAN);

  await h.reread({});
  expect(said()).toContain(CLEAN);

  button('Refresh').click();
  await h.refuse('readStatus', 'This repository is not trusted.', {
    code: 'untrusted',
    trust: { repository: '/work/repo/.git', asks: [] },
  });
  expect(said(), 'git was not run').not.toContain(CLEAN);
});
