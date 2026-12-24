// The pull request panel as a whole: what a branch needs for a pull request of its own, one being written, which is still
// there when it is come back to, and why something isn't shown, in the place of it.
import { expect, it } from 'vitest';
import { button } from '../../../../../_support/page.ts';
import { pressButton, said } from '../../_support/on-screen.ts';
import { REPOSITORY } from '../../_support/panel.ts';
import { changeOf, statusOf } from '../commit/_support/commit.ts';
import { buttons, drawPanel, openPanel, textIn, write } from './_support/panel.ts';
import { fileOf, prOf } from './_support/pull-requests.ts';

it('has the pull request being written after its files were looked at and after a reconnect, until it is created', async () => {
  const panel = await openPanel();
  await pressButton('New pull request');
  await panel.answer('suggestText', { title: 'the commit', body: 'what it did' });
  expect([textIn('Title'), textIn('Description')]).toEqual(['the commit', 'what it did']);
  await write('Title', 'what I call it');

  await pressButton('Back to files');
  expect(textIn('Title')).toBeUndefined();
  await pressButton('New pull request');
  expect(textIn('Title')).toBe('what I call it');

  await write('Description', 'and why');
  await panel.reconnect();
  await pressButton('New pull request');
  expect([textIn('Title'), textIn('Description')]).toEqual(['what I call it', 'and why']);

  await pressButton('Create pull request');
  expect(panel.latestAsk('create').event).toMatchObject({ title: 'what I call it', body: 'and why', base: 'main', draft: false });
  await panel.answer('create', prOf(3, { title: 'what I call it', headRefName: 'feature' }));
  expect(said()).toContain('what I call it #3');

  await panel.reconnect();
  await pressButton('New pull request');
  expect(textIn('Title'), 'which leaves the next one to be written from the start').toBe('');
});

it('leaves a field that was emptied empty, and one that nobody touched to what is suggested', async () => {
  const panel = await openPanel();
  await pressButton('New pull request');
  await write('Title', 'typed');
  await write('Title', '');
  await panel.answer('suggestText', { title: 'the commit', body: 'what it did' });
  expect(textIn('Title'), 'before there was a suggestion').toBe('the commit');
  expect(button('Create pull request').disabled).toBe(false);

  await write('Title', '');
  expect(textIn('Title')).toBe('');
  expect(button('Create pull request').disabled).toBe(true);
});

it.each([
  ['Publish branch', 'one that was not pushed', { hasUpstream: false }],
  ['New pull request', 'one that was pushed', {}],
  [undefined, 'the one others are merged into', { branch: 'main' }],
  [undefined, 'none, a commit being checked out', { branch: 'HEAD', hasUpstream: false }],
])('offers "%s" on %s', async (offered, _branch, status) => {
  await openPanel({ status });
  expect(buttons().filter((name) => name === 'Publish branch' || name === 'New pull request')).toEqual(offered ? [offered] : []);
});

it('publishes the branch, for a pull request to be of it', async () => {
  const panel = await openPanel({ status: { hasUpstream: false } });
  await pressButton('Publish branch');
  expect(panel.latestAsk('push').event).toMatchObject({ directory: '/work/repo' });
  expect(button('Publish branch').getAttribute('aria-busy')).toBe('true');
});

it('goes by the branch that is checked out as that changes, though Source Control is not shown', async () => {
  const panel = await openPanel({ status: { branch: 'one', hasUpstream: false } });
  expect(buttons()).toContain('Publish branch');

  // Another one is checked out in a terminal
  panel.send({ type: 'repository.CHANGED', directory: REPOSITORY, changed: changeOf({ status: true, history: true }) });
  await panel.answer('readStatus', statusOf({ branch: 'two' }));
  await panel.answer('findForBranch', null);
  await panel.answer('suggestBase', 'main');
  expect(buttons()).toContain('New pull request');
  expect(buttons()).not.toContain('Publish branch');
});

it("leads from one picked from the list back to the branch's own", async () => {
  const panel = await openPanel({ pr: prOf(5) });
  await panel.pick(prOf(7));
  expect(buttons()).toContain('Pull request: #7 PR 7');

  await pressButton('Back to current branch');
  await panel.answer('findForBranch', prOf(5));
  expect(buttons()).toContain('Pull request: #5 PR 5');
  expect(buttons()).not.toContain('Back to current branch');
});

it('says that it reads until all that is shown is there', async () => {
  const isBusy = () => button('Refresh').getAttribute('aria-busy') === 'true';
  const panel = await drawPanel();
  await panel.answer('checkAccess', { access: 'ok' });
  expect(buttons()).toContain('Checking…');
  await panel.answer('findForBranch', prOf(5));
  expect(isBusy()).toBe(true);
  await panel.answer('readBranchDiff', [fileOf('a.ts')]);
  expect(isBusy()).toBe(false);

  await pressButton('Refresh');
  expect(isBusy()).toBe(true);
  expect(said(), 'what is there stays until it was read again').toContain('a.ts');
});

it('says why the files could not be read in their place, and reads them again there', async () => {
  const panel = await drawPanel();
  await panel.answer('checkAccess', { access: 'ok' });
  await panel.answer('findForBranch', null);
  await panel.refuse('suggestBase', 'There is no branch that this one could be merged into.');
  expect(said()).toContain("Couldn't load the changes");
  expect(said()).toContain('There is no branch that this one could be merged into.');

  await pressButton('Try again');
  await panel.answer('findForBranch', null);
  await panel.answer('suggestBase', 'main');
  await panel.answer('readBranchDiff', [fileOf('a.ts')]);
  expect(said()).not.toContain("Couldn't load the changes");
  expect(said()).toContain('a.ts');
});

it('says over what is there why something else could not be done, until the person has seen it', async () => {
  const panel = await openPanel({ pr: prOf(5), files: [fileOf('a.ts')] });
  panel.tell('pr', { type: 'pr.SELECT', number: 99 });
  await panel.refuse('readDetails', 'There is no pull request #99.');
  expect(said()).toContain('There is no pull request #99.');
  expect(said()).toContain('a.ts');

  await pressButton('Dismiss');
  expect(said()).not.toContain('There is no pull request #99.');
});

it('says of a repository that is not at GitHub only that', async () => {
  const panel = await drawPanel();
  const message = "This repository has no remote on GitHub, so it can't have pull requests here.";
  await panel.answer('checkAccess', { access: 'not-github', message });
  await panel.refuse('findForBranch', message, { kind: 'github', reason: 'not-github' });

  expect(said().split(message), 'once').toHaveLength(2);
  expect(said()).not.toContain('No changes');
  expect(said()).not.toContain("Couldn't load");
  expect(buttons()).not.toContain('Learn more');
});

it('says once why GitHub answers nothing for now, whichever ask it was that heard it', async () => {
  const message = 'GitHub has had as many questions as it takes for now.';
  const once = (when: string) => expect(said().split(message), when).toHaveLength(2);
  const panel = await drawPanel();
  await panel.refuse('findForBranch', message, { kind: 'github', reason: 'rate-limited' });
  once('in the place of what is not there');

  await panel.answer('checkAccess', { access: 'rate-limited', message });
  once('over it');
});

it('offers the sign-in where it is needed, and says why one that is held is not enough', async () => {
  const panel = await drawPanel();
  const message = 'Your GitHub sign-in is no longer valid.';
  await panel.answer('checkAccess', { access: 'signed-out', message });
  await panel.refuse('findForBranch', message, { kind: 'github', reason: 'signed-out' });
  await panel.answer('readAccount', null);
  expect(buttons()).toContain('Sign in to GitHub');
  expect(said(), 'nobody is signed in, which is all there is to say').not.toContain(message);

  panel.tell('github', { type: 'github.ACCOUNT_CHANGED', account: { login: 'me' } });
  panel.tell('pr', { type: 'pr.REFRESH' });
  await panel.answer('checkAccess', { access: 'signed-out', message });
  expect(said()).toContain(message);
});

it('says so where the folder has no Git repository', async () => {
  const panel = await drawPanel();
  await panel.refuse('findForBranch', 'not a git repository', { code: 'not-a-repository' });
  expect(said()).toContain('No Git repository');
  expect(said()).not.toContain("Couldn't load");
});
