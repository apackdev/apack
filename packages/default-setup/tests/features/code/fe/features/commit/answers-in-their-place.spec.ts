// What the panel waits on belongs to the folder, the stash list or the history it was asked of. A folder change leaves
// nothing busy and no write outstanding; a stash's files go when the list moves; and a file's history is asked for again
// as that file's.
import { expect, it } from 'vitest';
import type { ChangedFile } from '@apackdev/git';
import { isWorking } from '#features/code/fe/features/commit/worktrees.ts';
import { settle } from '@apackdev/sdk/testing/fe';
import { changeOf, startCommit, statusOf, type CommitHarness } from './_support/commit.ts';

it('leaves nothing busy and no write outstanding when the surface starts over another folder', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PUSH', commits: 1 });
  h.tell('stashes', { type: 'STASH' });
  h.tell('worktrees', { type: 'SWITCH_TO', path: '/work/one-wt' });
  h.send({ type: 'commit.STAGE_FILES', paths: ['a.txt'] });

  h.startOver('/work/two');

  for (const ask of ['push', 'switchWorktree', 'stage']) {
    expect(h.latestAsk(ask).stopped, `${ask} is waited on by nobody`).toBe(true);
  }
  expect(h.part('remotes').pending.push).toBe(false);
  expect(h.part('stashes').pending.stash).toBe(false);
  expect(isWorking(h.part('worktrees'))).toBe(false);
  // The new folder's status is shown: no write of the folder before is waited on
  await h.latestAsk('readStatus').answer(statusOf({ files: [{ path: 'b.txt', status: 'modified', staged: false }] }));
  expect(h.open().data.files.map(({ path }) => path)).toEqual(['b.txt']);

  // It may take a message, which is let go of once it has. Nothing else comes of it here
  await h.latestAsk('stash').refuse('Nothing to stash', { kind: 'git' });
  expect(h.open().data.failure).toBeNull();
});

it('does nothing with the yes to a question that was asked of the folder before', async () => {
  const h = startCommit();
  const said = Promise.withResolvers<boolean>();
  h.prompts.confirm = () => said.promise;
  h.tell('recovery', { type: 'DISCARD', paths: ['a.txt'] });
  await h.latestAsk('previewDiscard').answer([]);

  h.startOver('/work/two');
  said.resolve(true);
  await settle();

  expect(h.asksOf('discard')).toEqual([]);
});

async function stashesListed(h: CommitHarness, messages: string[]) {
  h.tell('stashes', { type: 'READ' });
  await h
    .latestAsk('readStashes')
    .answer(messages.map((message, index) => ({ index, ref: `stash@{${index}}`, message, date: `2026-11-1${index}` })));
}
const filesOf = (path: string): ChangedFile[] => [{ path, status: 'modified', added: 1, removed: 0, binary: false }];

it("lets go of a stash's files once the list moves, and of an ask made of the list before", async () => {
  const h = startCommit();
  await stashesListed(h, ['first', 'second']);
  h.tell('stashes', { type: 'TOGGLE_FILES', index: 0 });
  await h.latestAsk('readStashChanges').answer(filesOf('first.txt'));
  h.tell('stashes', { type: 'TOGGLE_FILES', index: 1 });
  const askedBefore = h.latestAsk('readStashChanges');

  // The first stash is dropped: the second is at index 0 now
  await stashesListed(h, ['second']);

  expect(askedBefore.stopped).toBe(true);
  expect(h.part('stashes').data.files).toEqual({});
});

it("keeps a stash's files open when the list is read again unchanged", async () => {
  const h = startCommit();
  await stashesListed(h, ['first']);
  h.tell('stashes', { type: 'TOGGLE_FILES', index: 0 });
  await h.latestAsk('readStashChanges').answer(filesOf('first.txt'));

  await stashesListed(h, ['first']);

  expect(h.part('stashes').data.files).toEqual({ 0: filesOf('first.txt') });
});

it("asks for a file's history again as that file's when the history moves, and shows the answer", async () => {
  const h = startCommit();
  h.send({ type: 'commit.SHOWN' });
  h.tell('history', { type: 'SHOW_FILE', path: 'a.txt' });

  h.send({ type: 'repository.CHANGED', changed: changeOf({ history: true }) });

  expect(h.latestAsk('readHistory').event).toEqual({ type: 'readHistory', directory: '/work/one', path: 'a.txt' });
  const commit = { hash: 'abc', parents: [], subject: 'edit a', authorName: 'A', authorEmail: 'a@x', date: '2026-11-14', refs: [] };
  await h.latestAsk('readHistory').answer({ commits: [commit] });
  expect(h.part('history').data.commits).toEqual([commit]);
});
