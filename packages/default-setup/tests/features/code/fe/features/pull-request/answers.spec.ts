// Which answers the pull request panel takes, and what each one ends: a read asked again stops waiting on the one
// before, an error ends only the ask or write it answers, and nothing of one folder or pull request is left on
// the next.
import { describe, expect, it } from 'vitest';
import { newDraft } from '#features/code/fe/features/pull-request/drafts.ts';
import { commentOf, detailsOf, fileOf, prOf, startPullRequests, threadOf } from './_support/pull-requests.ts';

describe('a read asked again', () => {
  it('takes the details of the pull request picked last, not an earlier pick answered late', async () => {
    const h = startPullRequests();
    h.send({ type: 'pr.SELECT', number: 3 });
    h.send({ type: 'pr.SELECT', number: 9 });

    expect(h.asksOf('readDetails')[0]!.stopped, 'the first pick is no longer waited on').toBe(true);
    await h.answer('readDetails', detailsOf(prOf(3)), 0);
    expect(h.shown()).toBeUndefined();

    await h.answer('readDetails', detailsOf(prOf(9)), 1);
    expect(h.shown()?.number).toBe(9);
  });

  it('takes the review threads of the latest ask, not an earlier one answered late', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    h.send({ type: 'pr.REFRESH' });
    await h.answer('readDetails', detailsOf(prOf(1)));

    await h.answer('readThreads', [threadOf('new')], 1);
    await h.answer('readThreads', [threadOf('old')], 0);

    expect(h.said().threads.map(({ id }) => id)).toEqual(['new']);
  });

  it('takes the base of the latest ask, not an earlier one answered late', async () => {
    const h = startPullRequests();
    await h.onBranch(null);
    await h.onBranch(null);

    await h.answer('suggestBase', 'develop', 1);
    await h.answer('suggestBase', 'main', 0);

    expect(h.open().data.baseBranch).toBe('develop');
  });

  it('takes no details read before the ones shown', async () => {
    const h = startPullRequests();
    const before = detailsOf(prOf(1, { title: 'before' }));
    await h.pick(prOf(1, { title: 'after' }));
    h.send({ type: 'pr.REFRESH' });
    await h.answer('readDetails', before);

    expect(h.shown()?.title).toBe('after');
  });
});

describe('an error ends the ask or write it answers, and no other', () => {
  it('leaves a merge running when the review threads fail', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    h.send({ type: 'pr.MERGE', method: 'squash' });

    await h.refuse('readThreads', 'threads failed');

    expect(h.selected()?.pending.merge).toBe(true);
    expect(h.failure()).toBe('threads failed');
  });

  it('ends the merge it answers and leaves the details being read', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    h.send({ type: 'pr.MERGE', method: 'merge' });
    h.send({ type: 'pr.REFRESH' });

    await h.refuse('merge', 'not mergeable');

    expect(h.selected()?.pending).toMatchObject({ merge: false, refresh: true });
  });

  it('is said until another folder is opened, all of it is read again, or the person has seen it', async () => {
    const h = startPullRequests();
    const fail = async () => {
      h.send({ type: 'pr.SELECT', number: 99 });
      await h.refuse('readDetails', 'not found');
      expect(h.failure()).toBe('not found');
    };
    await fail();
    h.send({ type: 'CODE_STARTED', directory: '/another' });
    expect(h.failure()).toBeUndefined();
    await fail();
    h.send({ type: 'pr.REFRESH' });
    expect(h.failure()).toBeUndefined();
    await fail();
    h.send({ type: 'pr.DISMISS_ERROR' });
    expect(h.failure()).toBeUndefined();
  });
});

describe('changing pull request', () => {
  it("drops the last one's discussion and threads", async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(3));
    h.send({ type: 'pr.VIEW_DETAILS' });
    await h.answer('readDetails', detailsOf(prOf(3), [commentOf(1)]));
    await h.answer('readThreads', [threadOf('t3')]);

    // The branch moved to another pull request
    h.send({ type: 'repository.CHANGED' });
    await h.answer('findForBranch', prOf(9));

    expect(h.shown()?.number).toBe(9);
    expect(h.said()).toEqual({ comments: null, threads: [] });
  });

  it("reads the discussion on View when the one held is another pull request's", async () => {
    const h = startPullRequests();
    await h.pick(prOf(3), [commentOf(1)]);
    h.send({ type: 'pr.VIEW_FILES' });
    await h.onBranch(null);
    h.send({ type: 'pr.BACK_TO_BRANCH' });
    await h.answer('findForBranch', prOf(9));
    h.reset();

    h.send({ type: 'pr.VIEW_DETAILS' });

    expect(h.asked('readDetails')).toEqual([{ type: 'readDetails', directory: '/repo', number: 9 }]);
  });

  it('does not read the discussion again on View when it is held', async () => {
    const h = startPullRequests();
    await h.pick(prOf(3));
    h.reset();

    h.send({ type: 'pr.VIEW_DETAILS' });

    expect(h.asked('readDetails')).toEqual([]);
  });

  it('goes with the branch to another one, also while the details of the last are read again', async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(3));
    h.send({ type: 'pr.VIEW_DETAILS' });
    await h.answer('readDetails', detailsOf(prOf(3)));

    h.send({ type: 'pr.REFRESH' });
    await h.answer('findForBranch', prOf(9));
    await h.answer('readDetails', detailsOf(prOf(3)));

    expect(h.shown()?.number).toBe(9);
  });

  it('reads the details again once GitHub says that it was changed, and keeps what they said until then', async () => {
    const h = startPullRequests();
    const commits = [{ oid: 'c1', messageHeadline: 'first', committedDate: '2026-11-14T00:00:00Z' }];
    await h.onBranch(prOf(3));
    h.send({ type: 'pr.VIEW_DETAILS' });
    await h.answer('readDetails', detailsOf(prOf(3, { commits })));
    h.reset();

    // Its branch was pushed to, which its commits are not said with
    h.send({ type: 'repository.CHANGED' });
    await h.answer('findForBranch', prOf(3, { headRefOid: 'pushed', updatedAt: 'later' }));

    expect(h.shown()).toMatchObject({ headRefOid: 'pushed', commits });
    expect(h.asked('readDetails')).toHaveLength(1);
  });
});

describe('creating a pull request', () => {
  it('asks what the commits suggest when one is begun, stops asking when it is left, and holds none for the next', async () => {
    const h = startPullRequests();
    h.send({ type: 'pr.NEW_PR' });
    expect(h.open().at).toBe('open.create');
    const first = h.latestAsk('suggestText');
    expect(first.stopped).toBe(false);

    h.send({ type: 'pr.VIEW_FILES' });
    expect(first.stopped).toBe(true);

    h.send({ type: 'pr.NEW_PR' });
    await h.answer('suggestText', { title: 'auto title', body: 'auto body' });
    expect(h.open().data).toMatchObject({ suggested: { title: 'auto title', body: 'auto body' } });

    h.send({ type: 'CODE_STARTED', directory: '/repo' });
    expect(h.open().at).toBe('open.unknown');
    h.send({ type: 'pr.NEW_PR' });
    expect(h.open().data).toMatchObject({ suggested: null });
  });

  it('comes back to the files as the repository has them now', async () => {
    const h = startPullRequests();
    await h.onBranchOfNone();
    await h.answer('readBranchDiff', [fileOf('before.ts')]);

    h.send({ type: 'pr.NEW_PR' });
    h.send({ type: 'repository.CHANGED' });
    await h.answer('findForBranch', null);
    expect(h.open().at, 'what is being written is not left for it').toBe('open.create');

    h.reset();
    h.send({ type: 'pr.VIEW_FILES' });
    expect(h.open().at).toBe('open.none');
    await h.answer('suggestBase', 'main');
    expect(h.files(), 'until they are read').toEqual(['before.ts']);
    await h.answer('readBranchDiff', [fileOf('after.ts')]);
    expect(h.files()).toEqual(['after.ts']);
  });

  it('comes back to nothing that was held of the branch while that is being asked', async () => {
    const h = startPullRequests();
    await h.onBranchOfNone();
    h.send({ type: 'pr.NEW_PR' });
    h.send({ type: 'repository.CHANGED' });

    h.send({ type: 'pr.VIEW_FILES' });
    expect(h.open().at).toBe('open.unknown');
    await h.answer('findForBranch', prOf(5));
    expect(h.shown()?.number).toBe(5);
  });

  it('comes back to the one the branch was given elsewhere meanwhile', async () => {
    const h = startPullRequests();
    await h.onBranch(null);
    h.send({ type: 'pr.NEW_PR' });
    await h.onBranch(prOf(42));
    expect(h.open().at).toBe('open.create');

    h.send({ type: 'pr.VIEW_FILES' });

    expect(h.shown()?.number).toBe(42);
    expect(h.selected()?.data.isPicked).toBe(false);
  });

  it("shows the one that was made, and lets go of what was written for it by the branch's name in the checkout", async () => {
    const h = startPullRequests();
    await h.onBranchOfNone('develop');
    const draft = newDraft('/repo', 'local-name');
    draft.value = { title: 'typed' };
    h.send({ type: 'pr.NEW_PR' });
    h.send({ type: 'pr.CREATE', title: 'typed', body: '', base: '', isDraft: true, branch: 'local-name' });
    h.send({ type: 'pr.CREATE', title: 'typed', body: '', base: '', isDraft: true, branch: 'local-name' });
    expect(h.asked('create'), 'once').toEqual([
      { type: 'create', directory: '/repo', title: 'typed', body: '', base: 'develop', draft: true },
    ]);

    await h.answer('create', prOf(5, { headRefName: 'name-on-the-remote' }));

    expect(h.open().at).toBe('open.selected.detail');
    expect(h.shown()?.number).toBe(5);
    expect(newDraft('/repo', 'local-name').value).toEqual({});
  });

  it('lets go of what was written of one that was made while something else was looked at', async () => {
    const h = startPullRequests();
    await h.onBranch(null);
    newDraft('/repo', 'feature').value = { title: 'typed' };
    h.send({ type: 'pr.NEW_PR' });
    h.send({ type: 'pr.CREATE', title: 'typed', body: '', isDraft: false, branch: 'feature' });
    h.send({ type: 'CODE_STARTED', directory: '/other' });

    await h.answer('create', prOf(5));

    expect(newDraft('/repo', 'feature').value).toEqual({});
    expect(h.shown(), 'it is not of this folder').toBeUndefined();
  });

  it('keeps what was written of one that GitHub refused', async () => {
    const h = startPullRequests();
    await h.onBranch(null);
    newDraft('/repo', 'feature').value = { title: 'typed' };
    h.send({ type: 'pr.NEW_PR' });
    h.send({ type: 'pr.CREATE', title: 'typed', body: '', isDraft: false, branch: 'feature' });

    await h.refuse('create', 'No commits between main and feature');

    expect(h.open().at).toBe('open.create');
    expect(h.failure()).toBe('No commits between main and feature');
    expect(newDraft('/repo', 'feature').value).toEqual({ title: 'typed' });
  });
});

describe('one picked from the list', () => {
  it("is not waited for once it failed: the branch's own is asked for as before", async () => {
    const h = startPullRequests();
    await h.onBranchOfNone();

    h.send({ type: 'pr.SELECT', number: 99 });
    await h.refuse('readDetails', 'not found');
    expect(h.failure()).toBe('not found');

    h.send({ type: 'repository.CHANGED' });
    expect(h.open().at).toBe('open.unknown');
    await h.answer('findForBranch', null);
    expect(h.open().at).toBe('open.none');
  });

  it("leaves the branch's own where it failed, which goes on following the branch", async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(5));

    h.send({ type: 'pr.SELECT', number: 99 });
    await h.refuse('readDetails', 'not found');
    expect(h.shown()?.number).toBe(5);

    h.send({ type: 'repository.CHANGED' });
    await h.answer('findForBranch', prOf(10));
    expect(h.shown()?.number).toBe(10);
  });

  it("doesn't keep the branch's own from being shown where it failed before that was found", async () => {
    const h = startPullRequests();
    h.send({ type: 'pr.SELECT', number: 99 });
    await h.refuse('readDetails', 'not found');
    await h.answer('findForBranch', prOf(5));

    expect(h.shown()?.number).toBe(5);
  });

  it("is still waited for when the branch's own turns out to be gone, and is then shown whatever the branch has", async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(5));
    h.send({ type: 'repository.CHANGED' });
    h.send({ type: 'pr.SELECT', number: 7 });

    await h.answer('findForBranch', null);
    expect(h.latestAsk('readDetails').stopped).toBe(false);

    await h.answer('readDetails', detailsOf(prOf(7)));
    expect(h.shown()?.number).toBe(7);
    await h.onBranch(prOf(10));
    expect(h.shown()?.number).toBe(7);
  });

  it('is read again by a refresh, with its files', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7));
    await h.answer('readBranchDiff', [fileOf('a.ts')]);
    h.reset();

    h.send({ type: 'pr.REFRESH' });
    await h.answer('readDetails', detailsOf(prOf(7, { title: 'renamed' })));
    await h.answer('readBranchDiff', [fileOf('b.ts')]);

    expect(h.shown()?.title).toBe('renamed');
    expect(h.files()).toEqual(['b.ts']);
  });

  it.each([
    ['merged', { type: 'pr.MERGE', method: 'merge' }, 'merge', 'MERGED'],
    ['closed', { type: 'pr.CLOSE' }, 'close', 'CLOSED'],
  ] as const)("stays once it was %s, rather than the branch's own", async (_how, sent, ask, state) => {
    const h = startPullRequests();
    await h.onBranch(prOf(5));
    await h.pick(prOf(7));

    h.send(sent);
    await h.answer(ask);
    await h.answer('findForBranch', prOf(5));

    expect(h.shown()).toMatchObject({ number: 7, state });
  });
});

describe('another folder', () => {
  it('keeps nothing of the last one, so its branch pull request is shown once checked', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7), [commentOf(1)]);
    h.tellList({ type: 'READ' });
    await h.answer('list', { prs: [prOf(7)], next: null });
    h.write({ ask: 'addComment', body: 'pending' });
    h.send({ type: 'pr.REFRESH' });
    await h.refuse('readThreads', 'boom');
    expect(h.failure()).toBe('boom');

    h.send({ type: 'CODE_STARTED', directory: '/another' });

    expect(h.open()).toMatchObject({ at: 'open.unknown', data: { directory: '/another', failure: null, compared: {} } });
    expect(h.list().data).toMatchObject({ directory: '/another', prs: [], isRead: false });
    expect(h.latestAsk('readDetails').stopped, 'its details are no longer waited on').toBe(true);
    await h.refuse('addComment', 'boom');
    expect(h.failure()).toBeUndefined();

    await h.answer('findForBranch', prOf(11));
    expect(h.shown()?.number).toBe(11);
  });

  it('takes no answer to an ask made for the last one', async () => {
    const h = startPullRequests();
    h.send({ type: 'pr.SELECT', number: 7 });
    h.send({ type: 'CODE_STARTED', directory: '/another' });

    await h.answer('readDetails', detailsOf(prOf(7)), 0);

    expect(h.shown()).toBeUndefined();
  });
});

describe('the repository moving', () => {
  it.each([
    ['chosen', 'none', true, null, 'open.unknown'],
    ['come back to', 'none', false, null, 'open.unknown'],
    ['chosen', "the branch's own", true, prOf(5), 'open.selected.files'],
    ['come back to', "the branch's own", false, prOf(5), 'open.selected.files'],
  ])('asks GitHub nothing while the panel is hidden, and once when it is %s with %s in it', async (_how, _what, isNew, pr, at) => {
    const h = startPullRequests();
    await h.onBranch(pr);
    h.send({ type: 'pr.HIDDEN' });
    h.reset();

    h.send({ type: 'repository.CHANGED' });
    expect(h.made).toEqual([]);
    expect(h.open(), 'what was known of the branch is not').toMatchObject({ at, data: { branchPR: undefined } });

    h.send({ type: 'pr.SHOWN', isNew });
    expect(h.asked('findForBranch')).toHaveLength(1);
  });

  it('stops asking what the branch had before it', async () => {
    const h = startPullRequests();
    const before = h.latestAsk('findForBranch');
    h.send({ type: 'pr.HIDDEN' });
    h.send({ type: 'repository.CHANGED' });
    expect(before.stopped).toBe(true);
  });

  it('asks GitHub again while the panel is shown', async () => {
    const h = startPullRequests();
    h.reset();
    h.send({ type: 'repository.CHANGED' });
    expect(h.asked('findForBranch')).toHaveLength(1);
  });

  it('asks nothing again of what is come back to and has not changed', async () => {
    const h = startPullRequests();
    await h.onBranch(prOf(5));
    h.send({ type: 'pr.HIDDEN' });
    h.reset();
    h.send({ type: 'pr.SHOWN', isNew: false });
    expect(h.made).toEqual([]);
  });

  it('asks nothing of a folder opened while the panel is hidden', () => {
    const h = startPullRequests({ isShown: false });
    h.send({ type: 'CODE_STARTED', directory: '/another' });
    expect(h.made).toEqual([]);
  });
});

describe('"Check out base branch"', () => {
  it('asks for the pull, since a checkout pulls nothing by itself, and shows the changes there are then', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7, { baseRefName: 'develop', state: 'MERGED' }));

    h.send({ type: 'pr.CHECKOUT_BASE' });
    expect(h.latestAsk('checkout')).toMatchObject({
      to: 'default-setup/sourceControl',
      event: { type: 'checkout', directory: '/repo', branch: 'develop', pull: true },
    });

    await h.answer('checkout');
    expect(h.reportsOf('PR_SELECT_PANEL')).toEqual([{ type: 'PR_SELECT_PANEL', panel: 'commit' }]);
  });

  it('shows why the base was not checked out, on the panel that asked', async () => {
    const h = startPullRequests();
    await h.pick(prOf(7, { baseRefName: 'develop' }));
    h.send({ type: 'pr.CHECKOUT_BASE' });

    await h.refuse('checkout', 'Your local changes would be overwritten by checkout', { kind: 'git' });

    expect(h.failure()).toBe('Your local changes would be overwritten by checkout');
    expect(h.reportsOf('PR_SELECT_PANEL'), 'the commit panel is not shown for a checkout that did not happen').toEqual([]);
  });
});
