// What the pull request panel does with what GitHub said: whether it shows the app the repository's pull requests, and
// what came of a merge, a checkout, an edit and a deleted branch.
import { describe, expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { editDraft } from '#features/code/fe/features/pull-request/drafts.ts';
import { isBranchDeletable } from '#features/code/fe/features/pull-request/state.ts';
import { detailsOf, prOf, startPullRequests } from './_support/pull-requests.ts';

const SIGNED_OUT = { reason: 'signed-out' };

describe('the access', () => {
  it('is what a refusal about the sign-in says, and any other is an error', async () => {
    const h = startPullRequests();
    await h.refuse('findForBranch', 'Sign in to GitHub.', SIGNED_OUT);
    expect(h.open().data).toMatchObject({ access: { reason: 'signed-out', message: 'Sign in to GitHub.' }, failure: null });

    h.send({ type: 'pr.REFRESH' });
    await h.refuse('findForBranch', 'GitHub takes more at 10:00.', { reason: 'rate-limited' });
    expect(h.failure()).toBe('GitHub takes more at 10:00.');
    expect(h.open().at).toBe('open.unknown');
  });

  it('is asked again by each refresh until GitHub grants it, and not after', async () => {
    const h = startPullRequests();
    await h.answer('checkAccess', { access: 'signed-out', message: 'Sign in to GitHub.' });
    expect(h.open().data.access).toEqual({ reason: 'signed-out', message: 'Sign in to GitHub.' });

    h.send({ type: 'pr.REFRESH' });
    await h.refuse('checkAccess', 'Temporary network error');
    h.send({ type: 'pr.REFRESH' });
    expect(h.asked('checkAccess')).toHaveLength(3);
    await h.answer('checkAccess', { access: 'ok' });
    expect(h.open().data.access).toBe('ok');

    h.send({ type: 'pr.REFRESH' });
    expect(h.asked('checkAccess')).toHaveLength(3);
  });

  it('is what was refused last, whatever an earlier check of it still says', async () => {
    const h = startPullRequests();
    const check = h.latestAsk('checkAccess');
    await h.refuse('findForBranch', 'Sign in to GitHub.', SIGNED_OUT);
    await check.answer({ access: 'ok' });
    expect(h.open().data.access).toMatchObject({ reason: 'signed-out' });
  });

  it('is asked anew for another account, once somebody looks', async () => {
    const h = startPullRequests();
    await h.answer('checkAccess', { access: 'signed-out', message: 'Sign in to GitHub.' });
    h.send({ type: 'pr.HIDDEN' });
    h.reset();

    h.send({ type: 'github.ACCOUNT_CHANGED' });
    expect(h.open().data.access, 'nothing is said of the account before').toBeNull();
    expect(h.made).toEqual([]);

    h.send({ type: 'pr.SHOWN', isNew: false });
    expect(h.asked('checkAccess')).toHaveLength(1);
    h.send({ type: 'github.ACCOUNT_CHANGED' });
    expect(h.asked('checkAccess')).toHaveLength(2);
    expect(h.asked('findForBranch'), 'and what it is shown of the branch').toHaveLength(2);
  });
});

describe('the branch of one that is over', () => {
  const merged = prOf(7, { state: 'MERGED' });

  it("may be deleted only where it is the checkout's remote's and no other open pull request is from it", () => {
    expect(isBranchDeletable(merged)).toBe(true);
    expect(isBranchDeletable({ ...merged, headInRemote: false }), "another repository's").toBe(false);
    expect(isBranchDeletable({ ...merged, isCrossRepository: true }), "a fork's, the checkout being of that fork").toBe(true);
    expect(isBranchDeletable({ ...merged, openFromSameHead: [8] })).toBe(false);
    expect(isBranchDeletable(prOf(7))).toBe(false);
    expect(isBranchDeletable({ ...merged, openFromSameHead: undefined }), 'not read: the backend asks before it deletes').toBe(true);
  });

  it('is asked about first, by its name, and deleted by the number of its pull request', async () => {
    const h = startPullRequests();
    await h.pick(merged);
    h.send({ type: 'pr.DELETE_BRANCH' });
    expect(h.prompts.confirmations).toMatchObject([{ title: 'Delete feature-7 on GitHub?', danger: true }]);
    expect(h.asked('deleteBranch')).toEqual([]);

    await settle();
    expect(h.asked('deleteBranch')).toEqual([{ type: 'deleteBranch', directory: '/repo', number: 7 }]);
  });

  it('is left where the person says no, and not asked about where it may not be deleted', async () => {
    const h = startPullRequests({ confirm: false });
    await h.pick(merged);
    h.send({ type: 'pr.DELETE_BRANCH' });
    await settle();
    expect(h.asked('deleteBranch')).toEqual([]);

    await h.pick({ ...merged, number: 9, headInRemote: false });
    h.send({ type: 'pr.DELETE_BRANCH' });
    expect(h.prompts.confirmations).toHaveLength(1);
  });

  it('leaves the checkout with none once it is gone, whatever a check from before finds', async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(7));
    h.send({ type: 'pr.MERGE', method: 'merge' });
    await h.answer('merge');
    const check = h.latestAsk('findForBranch');
    expect(check.stopped).toBe(false);

    h.send({ type: 'pr.DELETE_BRANCH' });
    await settle();
    await h.answer('deleteBranch');
    expect(check.stopped).toBe(true);
    expect(h.open().at).toBe('open.none');

    // GitHub goes on finding it by the name of its branch
    await check.answer(merged);
    expect(h.shown()).toBeUndefined();
  });

  it("leads back to the checkout's own where it was one picked from the list", async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(5));
    await h.pick(merged);
    h.send({ type: 'pr.DELETE_BRANCH' });
    await settle();
    await h.answer('deleteBranch');
    await h.answer('findForBranch', prOf(5));

    expect(h.shown()?.number).toBe(5);
  });
});

describe('an edit', () => {
  it('sends what is another now, is over once GitHub has it, and is what the next one starts from', async () => {
    const h = startPullRequests();
    const pr = prOf(7, { body: 'shown', rawBody: 'written' });
    await h.pick(pr);
    const edit = { title: 'PR 7', body: 'saved', base: 'main' };
    editDraft(pr.url).value = { ...edit };
    h.send({ type: 'pr.SAVE_EDIT', edit });
    expect(h.asked('update')).toEqual([{ type: 'update', directory: '/repo', number: 7, body: 'saved' }]);

    await h.answer('update');
    expect(editDraft(pr.url).value).toBeNull();
    expect(h.shown()).toMatchObject({ body: 'saved', rawBody: 'saved' });
  });

  it('is over as well where another pull request is looked at once GitHub has it', async () => {
    const h = startPullRequests();
    const pr = prOf(7);
    await h.pick(pr);
    const edit = { title: 'new title', body: '', base: 'main' };
    editDraft(pr.url).value = { ...edit };
    h.send({ type: 'pr.SAVE_EDIT', edit });
    await h.pick(prOf(8));

    await h.answer('update');

    expect(editDraft(pr.url).value).toBeNull();
    expect(h.shown()).toMatchObject({ number: 8, title: 'PR 8' });
  });

  it('is kept where GitHub refuses it, and where more was typed since', async () => {
    const h = startPullRequests();
    const pr = prOf(7);
    await h.pick(pr);
    const edit = { title: 'new title', body: '', base: 'main' };
    editDraft(pr.url).value = { ...edit };
    h.send({ type: 'pr.SAVE_EDIT', edit });
    await h.refuse('update', 'refused');
    expect(editDraft(pr.url).value).toEqual(edit);
    expect(h.failure()).toBe('refused');

    h.send({ type: 'pr.SAVE_EDIT', edit });
    editDraft(pr.url).value = { ...edit, title: 'newer title' };
    await h.answer('update', detailsOf(prOf(7, { title: 'new title' })));
    expect(editDraft(pr.url).value).toMatchObject({ title: 'newer title' });
  });

  it('that changes nothing is over without a word to GitHub', async () => {
    const h = startPullRequests();
    const pr = prOf(7, { body: 'shown', rawBody: 'written' });
    await h.pick(pr);
    const edit = { title: 'PR 7', body: 'written', base: 'main' };
    editDraft(pr.url).value = { ...edit };
    h.send({ type: 'pr.SAVE_EDIT', edit });

    expect(h.asked('update')).toEqual([]);
    expect(editDraft(pr.url).value).toBeNull();
  });
});

describe('a merge', () => {
  it('is of the head that is shown, by its commit, and once', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7));
    h.send({ type: 'pr.MERGE', method: 'squash' });
    h.send({ type: 'pr.MERGE', method: 'squash' });
    expect(h.asked('merge')).toEqual([{ type: 'merge', directory: '/repo', number: 7, method: 'squash', sha: 'head-of-7' }]);
  });

  it('that was refused is said so until it is asked for again, and not taken back by a second press', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7));
    h.send({ type: 'pr.MERGE', method: 'merge' });
    await h.refuse('merge', 'nothing was merged', { reason: 'head-moved' });
    expect(h.failure()).toBe('nothing was merged');

    h.send({ type: 'pr.MERGE', method: 'merge' });
    expect(h.failure(), 'not left beside the merge that follows it').toBeUndefined();
    await h.refuse('readBranchDiff', 'no files');
    h.send({ type: 'pr.MERGE', method: 'merge' });
    expect(h.failure(), 'the merge under way is still the same').toBe('no files');
  });

  it('that was refused shows the pull request as GitHub has it now, where it says so', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7));
    h.send({ type: 'pr.MERGE', method: 'merge' });
    await h.refuse('merge', 'it has conflicts', { reason: 'failed', details: detailsOf(prOf(7, { mergeable: 'CONFLICTING' })) });

    expect(h.shown()?.mergeable).toBe('CONFLICTING');
    expect(h.failure()).toBe('it has conflicts');
  });
});

it('checks out an open pull request once at a time, and says what the checkout did', async () => {
  const h = startPullRequests();
  await h.pick(prOf(7, { state: 'MERGED' }));
  h.send({ type: 'pr.CHECKOUT' });
  expect(h.asked('checkout'), 'a merged one is not checked out').toEqual([]);

  await h.pick(prOf(8));
  h.send({ type: 'pr.CHECKOUT' });
  h.send({ type: 'pr.CHECKOUT' });
  expect(h.asked('checkout')).toEqual([{ type: 'checkout', directory: '/repo', number: 8 }]);

  await h.answer('checkout', { branch: 'pr/8', checkout: 'kept' });
  expect(h.prompts.notices).toMatchObject([{ kind: 'success', title: 'Checked out #8' }]);
  expect(h.prompts.notices[0]!.text).toMatch(/^You're now on pr\/8\. It wasn't updated/);

  h.send({ type: 'pr.CHECKOUT' });
  await h.refuse('checkout', 'Cannot switch branches', { kind: 'git' });
  expect(h.failure()).toBe('Cannot switch branches');
  expect(h.prompts.notices).toHaveLength(1);
});

it('makes a draft of one, and one of a draft', async () => {
  const h = startPullRequests();
  await h.pick(prOf(7));
  h.send({ type: 'pr.TOGGLE_DRAFT' });
  await h.answer('setDraft');
  expect(h.shown()?.isDraft).toBe(true);
  h.send({ type: 'pr.TOGGLE_DRAFT' });
  expect(h.asked('setDraft').map(({ isDraft }) => isDraft)).toEqual([true, false]);
});
