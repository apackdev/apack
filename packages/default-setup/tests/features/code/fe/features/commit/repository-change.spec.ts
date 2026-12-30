// The news that a repository changed says which parts of it did, and the commit panel asks again for those
// alone. An edited file changes the status; reading the log, the stashes and the worktrees again for it is three
// git processes in every window that nobody needs. A change in a tab is that tab's to read (`open-files.spec.ts`).
import { expect, it } from 'vitest';
import type { RepositoryChange } from '@apackdev/git';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import { ref } from '#generated/ref.ts';
import { changeOf, startCommit } from './_support/commit.ts';

const askedAfter = (changed: Partial<RepositoryChange>) => {
  const h = startCommit();
  h.send({ type: 'commit.SHOWN' });
  h.reset();
  h.send({ type: 'repository.CHANGED', changed: changeOf(changed) });
  return h.asked().toSorted();
};

it.each<[string, Partial<RepositoryChange>, string[]]>([
  ['the status alone when only that changed', { status: true }, ['readStatus']],
  ['the log when the history changed', { history: true }, ['readHistory']],
  ['the log when a branch or a tag moved, which it names, and the branches', { refs: true }, ['readBranches', 'readHistory']],
  ['the stashes when those changed', { stashes: true }, ['readStashes']],
  ['the worktrees when those changed', { worktrees: true }, ['readWorktrees']],
  [
    'each of them when all of them changed',
    { status: true, history: true, stashes: true, worktrees: true },
    ['readHistory', 'readStashes', 'readStatus', 'readWorktrees'],
  ],
])('asks for %s', (_what, changed, asks) => {
  expect(askedAfter(changed)).toEqual(asks);
});

it('asks nothing while the window does not show the code surface, and asks for all that changed when it does', () => {
  const h = startCommit();

  h.send({ type: 'repository.CHANGED', changed: changeOf({ status: true, diffs: true, files: ['a.ts'] }) });
  h.send({ type: 'repository.CHANGED', changed: changeOf({ history: true, diffs: true, files: ['b.ts'] }) });
  expect(h.read().at).toBe('open.hidden');
  expect(h.asked(), 'not shown').toEqual([]);

  h.send({ type: 'commit.SHOWN' });
  expect(h.read().at).toBe('open.shown');
  expect(h.asked().toSorted()).toEqual(['readHistory', 'readStatus']);

  h.reset();
  h.send({ type: 'commit.HIDDEN', isStatusUsed: false });
  expect(h.read().at).toBe('open.hidden');
  h.send({ type: 'repository.CHANGED', changed: changeOf({ status: true }) });
  expect(h.asked(), 'hidden again').toEqual([]);
  h.send({ type: 'commit.SHOWN' });
  h.send({ type: 'commit.SHOWN' });
  expect(h.read().at).toBe('open.shown');
  expect(h.asked(), 'what was missed is asked about once').toEqual(['readStatus']);
});

// The pull requests go by it for what is checked out, and the backend checks nothing more until a window has asked
it('reads the status alone while another panel goes by it, and the rest once it is shown', () => {
  const h = startCommit();
  const askedBy = (does: () => void) => {
    h.reset();
    does();
    return h.asked().toSorted();
  };
  h.send({ type: 'repository.CHANGED', changed: changeOf({ status: true, history: true }) });

  const isUsed = () => h.send({ type: 'commit.HIDDEN', isStatusUsed: true });
  expect(askedBy(isUsed), 'what it missed until then').toEqual(['readStatus']);
  expect(askedBy(isUsed), 'which is read once').toEqual([]);

  const changes = () => h.send({ type: 'repository.CHANGED', changed: changeOf({ status: true, stashes: true }) });
  expect(askedBy(changes)).toEqual(['readStatus']);
  expect(
    askedBy(() => h.send({ type: 'commit.SHOWN' })),
    'the rest',
  ).toEqual(['readHistory', 'readStashes']);

  h.send({ type: 'commit.HIDDEN', isStatusUsed: true });
  h.send({ type: 'commit.HIDDEN', isStatusUsed: false });
  expect(askedBy(changes), 'nobody goes by it any more').toEqual([]);
});

it('stays shown when another folder is opened', () => {
  const h = startCommit();
  h.send({ type: 'commit.SHOWN' });
  h.startOver('/work/two');
  expect(h.read().at).toBe('open.shown');
});

it('has the message of each folder there, and one being written for a folder in no other', async () => {
  const h = startCommit({ directory: '/repo-a' });
  h.tell('composer', { type: 'TYPED', message: 'feat: repo a draft' });
  h.tell('composer', { type: 'GENERATE' });
  const writing = h.latestAsk('generateMessage');
  expect(h.part('composer')).toMatchObject({ data: { message: 'feat: repo a draft' }, pending: { generate: true } });

  h.startOver('/repo-b');
  expect(h.part('composer')).toMatchObject({ data: { message: '' }, pending: { generate: false } });
  // What was being written was for the other one
  await writing.answer('feat: repo a');
  expect(h.part('composer').data.message).toBe('');

  h.tell('composer', { type: 'TYPED', message: 'fix: repo b draft\n\nSigned-off-by: B' });
  h.startOver('');
  expect(h.read().at).toBe('closed');
  h.startOver('/repo-b');
  expect(h.part('composer').data).toMatchObject({ message: 'fix: repo b draft\n\nSigned-off-by: B', ending: 'Signed-off-by: B' });
  h.startOver('/repo-a');
  expect(h.part('composer').data).toMatchObject({ message: 'feat: repo a draft', ending: null });
});

it('keeps no message that a commit was made with', async () => {
  const h = startCommit({ directory: '/repo-a' });
  const kept = () => surfaceDrafts(ref('code')).names();
  h.tell('composer', { type: 'TYPED', message: 'feat: done' });
  expect(kept()).toEqual(['commit-message:/repo-a']);
  h.tell('composer', { type: 'COMMIT' });
  await h.latestAsk('commit').answer({ id: 'abc123' });
  expect(kept()).toEqual([]);
});
