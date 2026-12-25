// Each list the panel shows beside the status is read again when it is asked for: the read under way is stopped,
// so what is shown is always the answer to the latest ask, and never one made over the folder that was open before.
import { expect, it } from 'vitest';
import { startCommit, type CommitHarness } from './_support/commit.ts';

const stash = (of: string) => ({ index: 0, ref: 'stash@{0}', message: of, date: '' });
const worktree = (of: string) => ({ path: of, head: 'abc', branch: 'main', isBare: false, isCurrent: true, isMain: true, isLocked: false });
const commit = (of: string) => ({ hash: of, parents: [], subject: of, authorName: '', authorEmail: '', date: '', refs: [] });

const LISTS = [
  {
    ask: 'readBranches',
    trigger: (h: CommitHarness) => h.tell('remotes', { type: 'READ' }),
    read: (h: CommitHarness) => h.part('remotes').data.branches,
    answer: (of: string): unknown => ({ branches: [of], standing: {} }),
    shown: (of: string): unknown[] => [of],
  },
  {
    ask: 'readStashes',
    trigger: (h: CommitHarness) => h.tell('stashes', { type: 'READ' }),
    read: (h: CommitHarness) => h.part('stashes').data.list,
    answer: (of: string): unknown => [stash(of)],
    shown: (of: string): unknown[] => [stash(of)],
  },
  {
    ask: 'readWorktrees',
    trigger: (h: CommitHarness) => h.tell('worktrees', { type: 'READ' }),
    read: (h: CommitHarness) => h.part('worktrees').data.list,
    answer: (of: string): unknown => [worktree(of)],
    shown: (of: string): unknown[] => [worktree(of)],
  },
  {
    ask: 'readHistory',
    trigger: (h: CommitHarness) => h.tell('history', { type: 'READ' }),
    read: (h: CommitHarness) => h.part('history').data.commits,
    answer: (of: string): unknown => ({ commits: [commit(of)] }),
    shown: (of: string): unknown[] => [commit(of)],
  },
] as const;

it.each(LISTS)(
  'shows what answers the latest $ask, and stops waiting on the one made over the folder before',
  async ({ ask, read, answer, shown }) => {
    const h = startCommit({ directory: null });
    h.startOver('/work/one');
    h.startOver('/work/two');
    const [overOne, overTwo] = h.asksOf(ask);

    expect(overOne!.stopped).toBe(true);
    await overOne!.answer(answer('one'));
    expect(read(h), 'the answer of the folder before is not shown').toEqual([]);

    await overTwo!.answer(answer('two'));
    expect(read(h)).toEqual(shown('two'));
  },
);

it.each(LISTS)(
  'asks for $ask again in place of the read under way, whose answer is not waited on',
  async ({ ask, trigger, read, answer, shown }) => {
    const h = startCommit({ directory: null });
    h.startOver('/work/one');
    trigger(h);
    const [earlier, latest] = h.asksOf(ask);

    expect(earlier!.stopped).toBe(true);
    await latest!.answer(answer('latest'));

    expect(read(h)).toEqual(shown('latest'));
  },
);

it('reads the log a page at a time, and starts from the newest again when it moves', async () => {
  const h = startCommit({ directory: null });
  h.startOver('/work/one');
  const hashes = () => h.part('history').data.commits.map(({ hash }) => hash);
  await h.latestAsk('readHistory').answer({ commits: [commit('3'), commit('2')], cursor: 'after 2' });

  h.tell('history', { type: 'READ_MORE' });
  expect(h.latestAsk('readHistory').event).toMatchObject({ cursor: 'after 2' });
  await h.latestAsk('readHistory').answer({ commits: [commit('1')] });
  expect(hashes()).toEqual(['3', '2', '1']);
  expect(h.part('history').data.nextPage, 'that was all of it').toBeNull();

  h.tell('history', { type: 'READ' });
  expect(h.latestAsk('readHistory').event).not.toHaveProperty('cursor');
  await h.latestAsk('readHistory').answer({ commits: [commit('4'), commit('3')], cursor: 'after 3' });
  expect(hashes()).toEqual(['4', '3']);
});
