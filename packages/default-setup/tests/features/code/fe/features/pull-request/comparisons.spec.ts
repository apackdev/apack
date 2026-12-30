// Which files a pull request is shown with: those of its own comparison, each held by what is compared with what.
import { describe, expect, it } from 'vitest';
import { detailsOf, fileOf, prOf, startPullRequests } from './_support/pull-requests.ts';

const FORK = { headRefName: 'feature', headInRemote: false };

describe('the files that differ', () => {
  it("of a branch with no pull request are never read as a picked one's, even onto the same base", async () => {
    const h = startPullRequests();
    await h.onBranchOfNone('main');
    await h.pick(prOf(7));

    await h.answer('readBranchDiff', [fileOf('branch-only.ts')], 0);

    expect(h.files(), "the pull request's comparison has no answer yet").toBeUndefined();
    h.send({ type: 'pr.BACK_TO_BRANCH' });
    await h.answer('findForBranch', null);
    expect(h.files(), 'the branch comparison has its own').toEqual(['branch-only.ts']);
  });

  it('are held for each of two that share a base, and are not asked for twice', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    await h.answer('readBranchDiff', [fileOf('a.ts')]);
    await h.pick(prOf(2));
    await h.answer('readBranchDiff', [fileOf('b.ts')]);
    expect(h.files()).toEqual(['b.ts']);
    h.reset();

    await h.pick(prOf(1));
    expect(h.files()).toEqual(['a.ts']);
    expect(h.asked('readBranchDiff')).toEqual([]);
  });

  it("are each fork's own where two have a branch of the same name", async () => {
    const h = startPullRequests();
    await h.pick(prOf(1, FORK));
    await h.answer('readBranchDiff', [fileOf('one.ts')]);
    await h.pick(prOf(2, FORK));

    expect(h.files()).toBeUndefined();
    expect(h.asked('readBranchDiff').at(-1)).toMatchObject({ headBranch: 'feature', prNumber: 2 });
  });

  it('of one switched away from change nothing that is shown', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    await h.pick(prOf(2));
    await h.answer('readBranchDiff', [fileOf('b.ts')], 1);
    await h.answer('readBranchDiff', [fileOf('a.ts')], 0);

    expect(h.files()).toEqual(['b.ts']);
  });

  it('are those onto the base it was given, not a late answer about the one before', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    h.send({ type: 'pr.SAVE_EDIT', edit: { title: 'PR 1', body: '', base: 'develop' } });
    await h.answer('update', detailsOf(prOf(1, { baseRefName: 'develop' })));

    await h.answer('readBranchDiff', [fileOf('old.ts')], 0);
    expect(h.files(), 'nothing has answered for develop').toBeUndefined();

    await h.answer('readBranchDiff', [fileOf('new.ts')]);
    expect(h.files()).toEqual(['new.ts']);
  });

  it('are read onto a new base also where its details could not be', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    h.send({ type: 'pr.SAVE_EDIT', edit: { title: 'PR 1', body: '', base: 'develop' } });
    await h.answer('update');

    expect(h.shown()?.baseRefName).toBe('develop');
    expect(h.asked('readBranchDiff').at(-1)).toMatchObject({ baseBranch: 'develop', prNumber: 1 });
  });

  it('are read again of each comparison once the repository has changed, and stay to be seen until then', async () => {
    const h = startPullRequests();
    await h.pick(prOf(1));
    await h.answer('readBranchDiff', [fileOf('a.ts')]);
    await h.pick(prOf(2));
    await h.answer('readBranchDiff', [fileOf('b.ts')]);
    h.send({ type: 'repository.CHANGED' });
    h.reset();

    await h.pick(prOf(1));
    await h.answer('readBranchDiff', [fileOf('a2.ts')]);
    await h.pick(prOf(2));
    expect(h.files(), 'reading one says nothing of another').toEqual(['b.ts']);
    expect(h.asked('readBranchDiff').map(({ prNumber }) => prNumber)).toEqual([1, 2]);
  });

  it('of a branch that moved are asked anew, whatever was being read of it', async () => {
    const h = startPullRequests();
    await h.onBranchOfNone('main');
    const before = h.latestAsk('readBranchDiff');

    h.send({ type: 'repository.CHANGED' });

    expect(before.stopped).toBe(true);
    await h.answer('findForBranch', null);
    await h.answer('suggestBase', 'main');
    await h.answer('readBranchDiff', [fileOf('moved.ts')]);
    expect(h.files()).toEqual(['moved.ts']);
  });
});

it('names the comparison a file is looked at in, for a tab to read, and the checkout one is opened from', async () => {
  const h = startPullRequests();
  await h.onBranchOfNone('main');
  h.send({ type: 'pr.VIEW_DIFF', path: 'a.ts', originalPath: 'was.ts' });
  await h.pick(prOf(1, { baseRefName: 'develop' }));
  h.send({ type: 'pr.VIEW_DIFF', path: 'a.ts', originalPath: 'was.ts' });
  h.send({ type: 'pr.OPEN_FILE', path: 'a.ts' });

  const changed = { folder: '/repo', path: 'a.ts', originalPath: 'was.ts' };
  expect(h.reports).toEqual([
    { type: 'PR_OPEN_DIFF', of: { ...changed, baseBranch: 'main' } },
    { type: 'PR_OPEN_DIFF', of: { ...changed, baseBranch: 'develop', headBranch: 'feature-1', prNumber: 1 } },
    { type: 'PR_OPEN_FILE', path: 'a.ts', checkoutOf: '/repo' },
  ]);
});

describe('what was under way of a pull request', () => {
  it('ends when another folder is opened, and none of it is said there', async () => {
    const h = startPullRequests();
    await h.pick(prOf(10));
    h.send({ type: 'pr.MERGE', method: 'squash' });
    h.send({ type: 'pr.CLOSE' });
    h.write({ ask: 'addComment', body: 'on the first folder' });
    const under = ['merge', 'close', 'addComment'].map((name) => h.latestAsk(name));
    expect(under.map(({ stopped }) => stopped)).toEqual([false, false, false]);

    h.send({ type: 'CODE_STARTED', directory: '/another' });
    expect(
      under.map(({ stopped }) => stopped),
      'the text of a comment is let go of once GitHub has it',
    ).toEqual([true, true, false]);

    await h.pick(prOf(20));
    for (const ask of under) await ask.refuse('it failed');
    expect(h.failure()).toBeUndefined();
    expect(h.shown()?.number).toBe(20);
  });

  it('says nothing of a comment that GitHub refused once another one is shown', async () => {
    const h = startPullRequests();
    await h.pick(prOf(20));
    h.write({ ask: 'addComment', body: 'on 20' });
    const comment = h.latestAsk('addComment');
    await h.pick(prOf(21));

    await comment.refuse('it failed');

    expect(h.failure()).toBeUndefined();
    expect(h.shown()?.number).toBe(21);
  });
});
