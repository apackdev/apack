// Where a commit is written: the trailers its message ends with, a commit or a stash of what is there, and, with nothing
// staged, what there is to push or to pull. The states behind it are the real ones.
import { expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import type { GitStatusFile } from '@apackdev/git';
import { button, press } from '../../../../../_support/page.ts';
import { byTestId, choose, pressButton, said, writeIn } from '../../_support/on-screen.ts';
import { REPOSITORY } from '../../_support/panel.ts';
import { changeOf } from './_support/commit.ts';
import { commitOf, openPanel, type Panel } from './_support/panel.ts';

const staged: GitStatusFile = { path: 'a.ts', status: 'modified', staged: true };
const unstaged: GitStatusFile = { path: 'b.ts', status: 'modified', staged: false };

const box = () => byTestId('commit-message') as HTMLTextAreaElement;
const write = (text: string) => writeIn(box(), text);
/** The wide button under the message that says this: the one beside the branch does the same, and is called the same */
const wide = (words: string) => [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === words);
const isThere = (words: string) => wide(words) !== undefined;
async function pressWide(words: string) {
  wide(words)!.click();
  await settle();
}
const messages = (h: Panel) => h.asksOf('commit').map(({ event }) => event.message);

it('lists the trailers git reads under the message, marks those the settings leave out of a commit, and takes one out when asked', async () => {
  const h = await openPanel({ status: { files: [staged] }, settings: { trailersRemovedOnCommit: ['co-authored-by'] } });
  const message = 'feat\n\nCo-authored-by: A\nSigned-off-by: B';
  await write(message);
  await h.answer('readTrailers', [
    { key: 'Co-authored-by', value: 'A' },
    { key: 'Signed-off-by', value: 'B' },
  ]);

  const trailers = [...document.querySelectorAll<HTMLElement>('[data-commit-trailer]')];
  expect(trailers.map((one) => one.textContent?.includes('removed on commit'))).toEqual([true, false]);

  await pressButton('Remove Signed-off-by from the message');
  expect(h.latestAsk('removeTrailer').event).toMatchObject({ message, trailer: { key: 'Signed-off-by', value: 'B' } });
});

it('takes one commit at a time: Commit is off from the press until its answer', async () => {
  const h = await openPanel({ status: { files: [staged] } });
  expect(button('Commit').disabled, 'there is no message').toBe(true);
  await write('Fix it');
  expect(button('Commit').disabled).toBe(false);

  await pressButton('Commit');
  expect(button('Commit').disabled, 'asked and not answered').toBe(true);
  button('Commit').click();
  expect(messages(h)).toEqual(['Fix it']);

  await h.refuse('commit', 'The hook refused it');
  expect(button('Commit').disabled, 'refused: it can be asked again').toBe(false);
  expect(said()).toContain('The hook refused it');
});

it('commits on Cmd+Enter or Ctrl+Enter in the message, only where Commit could be pressed', async () => {
  const h = await openPanel({ status: { files: [staged] } });
  box().focus();

  await press('Enter', { metaKey: true });
  expect(messages(h), 'no message: Commit could not be pressed').toEqual([]);
  await write('Fix it');
  await press('Enter');
  await press('Enter', { shiftKey: true, metaKey: true });
  expect(messages(h), 'Enter alone is a new line').toEqual([]);
  await press('Enter', { ctrlKey: true, isComposing: true });
  expect(messages(h), 'an input method is composing').toEqual([]);
  await press('Enter', { ctrlKey: true });
  expect(messages(h)).toHaveLength(1);
  await press('Enter', { metaKey: true });
  expect(messages(h), 'one commit at a time').toHaveLength(1);
});

it('keeps Commit off while something is in conflict, and says that is why', async () => {
  await openPanel({ status: { files: [staged, { path: 'c.ts', status: 'unmerged', staged: false }] } });
  await write('Merge');

  expect(button('Commit').title).toBe('Resolve the conflicts first.');
  expect(button('Commit').disabled).toBe(true);
});

it('keeps the message closed to typing while one is being written for it', async () => {
  const h = await openPanel({ status: { files: [staged] } });
  await pressButton('Generate commit message');
  expect(box().readOnly).toBe(true);
  await h.answer('generateMessage', 'Generated');
  expect([box().readOnly, box().value]).toEqual([false, 'Generated']);

  await pressButton('Generate commit message');
  await h.refuse('generateMessage', 'It is not signed in');
  expect([box().readOnly, box().value]).toEqual([false, 'Generated']);
  expect(said()).toContain('It is not signed in');
});

it('offers to amend the last commit where there is one, but not while git is in the middle of something', async () => {
  const h = await openPanel();
  expect(isThere('Amend last commit')).toBe(false);
  await h.answer('readHistory', { commits: [commitOf('1')] });

  await pressButton('Amend last commit');
  expect(h.asksOf('amend')).toHaveLength(1);
  await h.answer('amend', {});

  await h.reread({ operation: { kind: 'merge', subject: 'side' } });
  expect(button('Amend last commit').disabled).toBe(true);
});

it.each([
  ['Push (2 commits)', 'push', { commitsAhead: 2 }],
  ['Publish branch', 'push', { hasUpstream: false }],
  ['Pull (1 commit behind)', 'pull', { commitsBehind: 1 }],
  // Both have moved on: the remote refuses a push before that
  ['Pull (1 commit behind)', 'pull', { commitsAhead: 2, commitsBehind: 1 }],
])('has %s in place of Commit where nothing is staged, and Commit again where something is', async (name, asked, status) => {
  const h = await openPanel({ status: { ...status, files: [unstaged] } });
  expect(isThere('Commit')).toBe(false);
  await h.reread({ ...status, files: [staged] });
  expect([isThere('Commit'), isThere(name)]).toEqual([true, false]);

  await h.reread(status);
  await pressWide(name);
  expect(h.asked()).toContain(asked);
});

it.each([
  ['a branch that nobody published', { hasUpstream: false }],
  ['a branch that is behind', { commitsBehind: 1 }],
])('has Commit alone in the middle of a merge into %s, which can be pressed once the conflicts are settled', async (_name, status) => {
  const merging = { ...status, operation: { kind: 'merge', subject: 'side' } } as const;
  const h = await openPanel({ status: { ...merging, files: [{ path: 'c.ts', status: 'unmerged', staged: false }] } });
  await write('Merge');
  expect(wide('Commit')?.title).toBe('Resolve the conflicts first.');
  expect(button('Commit').disabled).toBe(true);

  // Settled with what was there before, so that nothing is staged: it is the commit that ends the merge
  await h.reread(merging);
  await pressWide('Commit');
  expect(messages(h)).toEqual(['Merge']);
});

it('offers nothing to publish where a commit is checked out and no branch', async () => {
  await openPanel({ status: { branch: 'HEAD', hasUpstream: false } });
  expect([isThere('Commit'), isThere('Publish branch')]).toEqual([true, false]);
});

it('offers to publish a branch only once there is a remote to publish it to, and says so until then', async () => {
  const h = await openPanel({ status: { hasUpstream: false } });
  await h.answer('readBranches', { branches: ['main'], standing: {}, remotes: [] });
  expect([isThere('Commit'), isThere('Publish branch')]).toEqual([true, false]);
  expect(button('This repository has no remote yet. Run "git remote add" in it to add one.').disabled).toBe(true);

  // One is added in a terminal
  h.send({ type: 'repository.CHANGED', directory: REPOSITORY, changed: changeOf({ refs: true }) });
  await h.answer('readBranches', { branches: ['main'], standing: {}, remotes: ['origin'] });
  expect([isThere('Commit'), isThere('Publish branch')]).toEqual([false, true]);
  expect(button('This branch has no remote branch yet. Publish it first.').disabled).toBe(true);
});

it('has a push stopped that waits on the network, which it says of it, and not that it was pushed', async () => {
  const h = await openPanel({ status: { commitsAhead: 2 } });
  expect(isThere('Stop pushing')).toBe(false);
  await pressWide('Push (2 commits)');
  h.latestAsk('push').tell({ during: 'push', stage: 'Writing objects', percent: 42 });
  await vi.waitFor(() => expect(isThere('Pushing: Writing objects 42%')).toBe(true));

  await pressButton('Stop pushing');
  expect(h.latestAsk('push').stopped).toBe(true);
  expect(h.prompts.notices.map(({ title }) => title)).toEqual(['Push stopped']);
  expect(isThere('Push (2 commits)')).toBe(true);
});

it('stashes all of it, or what is staged alone, under the message, which the stash takes with it', async () => {
  const h = await openPanel({ status: { files: [staged, unstaged] } });
  await write('Half done');
  await pressButton('More actions');
  await choose('Stash staged changes');
  expect(h.latestAsk('stash').event).toMatchObject({ message: 'Half done', stagedOnly: true });
  await h.answer('stash');
  expect(box().value).toBe('');

  await pressButton('More actions');
  await choose('Stash all changes');
  expect(h.latestAsk('stash').event).toMatchObject({ stagedOnly: false });
  expect(h.latestAsk('stash').event.message, 'git names one that has none').toBeUndefined();
});
