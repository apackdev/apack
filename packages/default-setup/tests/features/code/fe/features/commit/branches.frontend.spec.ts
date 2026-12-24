// The branch that is checked out, over the list of the others and of the tags: how another is checked out, and what can be
// done with each of them, with the pointer or from the keyboard.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { button, focused, input, press, pressMenuKey } from '../../../../../_support/page.ts';
import { buttonOf, choose, offered, pressButton, row, rows, said, writeIn } from '../../_support/on-screen.ts';
import { openPanel, type Panel } from './_support/panel.ts';

/** Opens the list over these branches, `main` being checked out, and this tag */
async function openPicker(h: Panel, branches = ['main', 'feature', 'fix/slow'], tag = 'v1') {
  await pressButton('Branch: main');
  await h.answer('readBranches', {
    branches,
    standing: Object.fromEntries(branches.map((name) => [name, { ahead: 0, behind: 0 }])),
    tags: [{ name: tag, commit: 'abcdef1234' }],
  });
}
const isOpen = () => document.querySelector('[role="tree"][aria-label="Branches"]') !== null;

it('reads the branches anew each time it is opened, finds one by a part of its name, and checks out the one pressed', async () => {
  const h = await openPanel();
  await openPicker(h);
  expect(rows('Branches')).toEqual(['main', 'feature', 'fix/slow']);
  expect(row('Branches', 'main').getAttribute('aria-current')).toBe('true');

  await writeIn(input('Search branches'), 'SLOW');
  expect(rows('Branches')).toEqual(['fix/slow']);
  row('Branches', 'fix/slow').click();
  await settle();
  expect(isOpen()).toBe(false);
  expect(h.latestAsk('checkout').event).toMatchObject({ branch: 'fix/slow' });
  h.latestAsk('checkout').tell({ during: 'checkout', stage: 'Updating files', percent: 30 });
  await expect.poll(() => button('Branch: main').textContent).toContain('Checking out: Updating files 30%');
  await h.answer('checkout');

  const reads = h.asksOf('readBranches').length;
  await openPicker(h);
  expect(h.asksOf('readBranches').length).toBe(reads + 1);
});

it('checks out exactly what was typed, which may be a branch the remote alone has, and keeps it to correct where there is none', async () => {
  const h = await openPanel();
  await openPicker(h);
  await writeIn(input('Search branches'), ' fea ');
  expect(rows('Branches'), 'one it would find').toEqual(['feature']);
  await press('Enter');
  await settle();
  expect(h.latestAsk('checkout').event).toMatchObject({ branch: 'fea' });

  await h.refuse('checkout', "There is no branch 'fea'.", { code: 'unknown-ref', missingBranch: 'fea' });
  await openPicker(h);
  expect(input('Search branches').value, 'as it was typed').toBe(' fea ');
  await press('Escape');
  await press('Escape');
  await settle();

  await pressButton('Create branch fea');
  expect(h.latestAsk('createBranch').event).toMatchObject({ branch: 'fea' });
  await h.answer('createBranch');
  await h.reread({ branch: 'fea' });
  await pressButton('Branch: fea');
  expect(input('Search branches').value, 'it is there now').toBe('');
});

it('is reached from the keyboard, with what can be done with a branch in the menu of its row', async () => {
  const h = await openPanel();
  button('Branch: main').focus();
  await press('Enter');
  await settle();
  await h.answer('readBranches', { branches: ['main', 'feature'], standing: { main: { ahead: 0, behind: 0 } }, tags: [] });
  expect(focused()).toBe('Search branches');

  await press('ArrowDown');
  expect(focused()).toBe('Branches');
  await press('ArrowDown');
  expect(h.latestAsk('previewMerge').event, 'what merging the one it is on would do').toMatchObject({ target: 'feature' });
  await h.answer('previewMerge', { kind: 'conflicts', files: ['a.ts', 'b.ts'] });
  await pressMenuKey();
  await settle();
  expect(offered()).toEqual(['Merge feature into main: conflicts in a.ts, b.ts', 'Rebase main onto feature']);

  await press('Escape');
  await settle();
  expect([offered(), focused()]).toEqual([[], 'Branches']);
  await press('Escape');
  await settle();
  expect([isOpen(), focused()]).toEqual([false, 'Branch: main']);
});

it('merges and rebases from the buttons of a row, but nothing while git is in the middle of something', async () => {
  const h = await openPanel();
  await openPicker(h);
  buttonOf('Branches', 'feature', 'Rebase main onto feature').click();
  await settle();
  expect(h.latestAsk('startOperation').event).toMatchObject({ kind: 'rebase', target: 'feature' });

  await openPicker(h);
  expect(buttonOf('Branches', 'fix/slow', 'Merge fix/slow into main').disabled, 'one is under way').toBe(true);
  await h.answer('startOperation', {});
  expect(buttonOf('Branches', 'fix/slow', 'Merge fix/slow into main').disabled).toBe(false);
  await h.reread({ operation: { kind: 'merge', subject: 'side' } });
  expect(buttonOf('Branches', 'fix/slow', 'Merge fix/slow into main').disabled).toBe(true);
});

it('renames a branch to what the person then writes, starting from what it is called', async () => {
  const h = await openPanel({ ask: 'trunk' });
  await openPicker(h);
  buttonOf('Branches', 'main', 'Rename main…').click();
  await settle();

  expect(h.prompts.questions).toMatchObject([{ title: 'Rename main', value: 'main' }]);
  expect(h.latestAsk('renameBranch').event).toMatchObject({ name: 'main', to: 'trunk' });
});

it('leaves a branch that is given the name it has, and makes one of the name that is written', async () => {
  const h = await openPanel({ ask: 'main' });
  await openPicker(h);
  buttonOf('Branches', 'main', 'Rename main…').click();
  await settle();
  expect(h.prompts.questions).toHaveLength(1);
  expect(h.asked()).not.toContain('renameBranch');

  await pressButton('New branch…');
  expect(h.latestAsk('createBranch').event).toMatchObject({ branch: 'main' });
});

it('pushes a tag only once that is confirmed, shows it busy, and says when it is pushed', async () => {
  const h = await openPanel({ confirm: true });
  await openPicker(h);
  expect(said()).toContain('abcdef1');
  buttonOf('Tags', 'v1', 'Push tag v1…').click();
  expect(h.asked(), 'asked first').not.toContain('pushTag');
  await settle();
  expect(h.prompts.confirmations).toMatchObject([{ title: 'Push tag v1?' }]);
  expect(h.latestAsk('pushTag').event).toMatchObject({ name: 'v1' });

  await openPicker(h);
  expect(buttonOf('Tags', 'v1', 'Push tag v1…').getAttribute('aria-busy')).toBe('true');
  expect(buttonOf('Tags', 'v1', 'Delete local tag v1…').disabled).toBe(true);
  await h.answer('pushTag');
  expect(buttonOf('Tags', 'v1', 'Push tag v1…').getAttribute('aria-busy')).toBeNull();
  expect(h.prompts.notices).toMatchObject([{ title: 'Pushed tag v1' }]);
});

it('deletes a tag here from its menu, unless the person thinks better of it', async () => {
  const h = await openPanel({ confirm: false });
  await openPicker(h);
  row('Tags', 'v1').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await settle();
  await choose('Delete local tag v1…');
  expect(h.prompts.confirmations).toMatchObject([{ title: 'Delete tag v1?', danger: true }]);
  expect(h.asked()).not.toContain('deleteTag');
});

it('pushes or pulls with the button beside it, which says how much there is, or why it can do neither', async () => {
  const h = await openPanel({ status: { commitsAhead: 2 } });
  const sync = () => document.querySelector<HTMLButtonElement>(':is([aria-label^="Push ("], [aria-label^="Pull ("])')!;
  expect(sync().getAttribute('aria-label')).toBe('Push (2 commits)');
  sync().click();
  await settle();
  expect(h.asked()).toContain('push');
  expect(sync().getAttribute('aria-busy')).toBe('true');
  await h.answer('push');

  await h.reread({ commitsBehind: 1, pullPreview: { kind: 'conflicts', files: ['a.ts'] } });
  expect(sync().getAttribute('aria-label')).toBe('Pull (1 commit behind): conflicts in a.ts');

  await h.reread({ commitsAhead: 2, commitsBehind: 1 });
  expect(sync().getAttribute('aria-label'), 'the remote refuses a push before this').toBe('Pull (1 commit behind)');
  sync().click();
  await settle();
  expect(h.asked()).toContain('pull');
  await h.answer('pull');

  await h.reread({ hasUpstream: false });
  expect(button('This branch has no remote branch yet. Publish it first.').disabled).toBe(true);
  await h.reread({ commitsAhead: 2, operation: { kind: 'merge', subject: 'side' } });
  expect(button('Finish or abort the operation in progress first.').disabled).toBe(true);
});

it('pulls with nothing known to bring, which is how the remote is asked for news', async () => {
  const h = await openPanel();
  expect(button('Pull').disabled).toBe(false);
  await pressButton('Pull');
  expect(h.asked()).toContain('pull');
});

it('says that a commit is checked out without a branch, and not that a branch is called HEAD', async () => {
  await openPanel({ status: { branch: 'HEAD', hasUpstream: false } });
  expect(button('Detached HEAD').getAttribute('aria-label')).toBeNull();
  expect(button('No branch is checked out.').disabled, 'there is none to publish').toBe(true);
});
