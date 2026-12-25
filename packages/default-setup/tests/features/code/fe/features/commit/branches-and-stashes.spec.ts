// A branch is made only when the user asks for one: a checkout that found no branch says which name it looked for, and
// making it is its own ask. A stash takes the commit message typed only when it was named with it; one applied or popped
// leaves the message alone.
import { expect, it } from 'vitest';
import { startCommit } from './_support/commit.ts';

it('says which branch a checkout found nowhere, and makes it only when asked to', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'CHECKOUT', branch: 'topic' });

  await h
    .latestAsk('checkout')
    .refuse('There is no branch named topic, here or on a remote.', { kind: 'git', code: 'unknown-ref', missingBranch: 'topic' });
  expect(h.part('remotes').pending.checkout).toBe(false);
  expect(h.open().data.failure).toMatchObject({ missingBranch: 'topic' });
  expect(h.asksOf('createBranch'), 'nothing made by itself').toEqual([]);

  h.tell('remotes', { type: 'CREATE_BRANCH', branch: 'topic' });

  expect(h.latestAsk('createBranch').event).toEqual({ type: 'createBranch', directory: '/work/one', branch: 'topic' });
  expect(h.part('remotes').pending.createBranch).toBe(true);
  expect(h.open().data.failure, 'the refusal it answers goes').toBeNull();
  await h.latestAsk('createBranch').answer(undefined);
  expect(h.part('remotes').pending.createBranch).toBe(false);
});

it('says what merging a branch would do, for the branch asked about last', async () => {
  const h = startCommit();
  h.tell('remotes', { type: 'PREVIEW_MERGE', target: 'one' });
  const ofOne = h.latestAsk('previewMerge');
  h.tell('remotes', { type: 'PREVIEW_MERGE', target: 'two' });
  expect(ofOne.stopped).toBe(true);
  expect(h.part('remotes').data.mergePreview).toEqual({ target: 'two', preview: null });

  await h.latestAsk('previewMerge').answer({ kind: 'clean' });
  expect(h.part('remotes').data.mergePreview).toEqual({ target: 'two', preview: { kind: 'clean' } });

  // Either branch may have moved since
  h.tell('remotes', { type: 'PREVIEW_MERGE', target: 'two' });
  expect(h.asksOf('previewMerge')).toHaveLength(3);
});

it('keeps the commit message typed through a stash of one file, and gives it to a stash named with it', async () => {
  const h = startCommit();
  h.tell('composer', { type: 'TYPED', message: 'Fix the thing' });

  h.tell('stashes', { type: 'STASH', message: 'src/a.ts', paths: ['src/a.ts'] });
  await h.latestAsk('stash').answer(undefined);
  expect(h.part('stashes').pending.stash).toBe(false);
  expect(h.part('composer').data.message).toBe('Fix the thing');

  h.tell('stashes', { type: 'STASH', message: 'Fix the thing', takesMessage: true });
  await h.latestAsk('stash').answer(undefined);
  expect(h.part('composer').data.message, 'the stash took the message').toBe('');
});

it('keeps a commit message typed since a stash was named with the one before it', async () => {
  const h = startCommit();
  h.tell('composer', { type: 'TYPED', message: 'Fix the thing' });
  h.tell('stashes', { type: 'STASH', message: 'Fix the thing', takesMessage: true });
  h.tell('composer', { type: 'TYPED', message: 'Another thing' });

  await h.latestAsk('stash').answer(undefined);

  expect(h.part('composer').data.message).toBe('Another thing');
});

it('leaves the commit message typed when a stash is applied or popped', async () => {
  const h = startCommit();
  h.tell('composer', { type: 'TYPED', message: 'Fix the thing' });

  h.tell('stashes', { type: 'POP', index: 0 });
  await h.latestAsk('popStash').answer(undefined);

  expect(h.part('composer').data.message).toBe('Fix the thing');
});
