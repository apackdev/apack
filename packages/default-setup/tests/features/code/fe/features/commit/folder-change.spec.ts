// What the panel holds was read from one folder. When the code surface starts over another, what the first
// was read as, the refusal git gave there and the discard it offered to undo are gone; starting again over the same folder,
// as a reconnect does, keeps them.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { startCommit, statusOf } from './_support/commit.ts';

const trust = {
  repository: '/work/one/.git',
  asks: [{ kind: 'hook' as const, name: 'pre-commit', file: '/work/one/.git/hooks/pre-commit' }],
};

/** A panel over `/work/one` holding a status, then a refusal, and an undone discard that left a file */
async function held() {
  const h = startCommit();
  h.tell('recovery', { type: 'DISCARD', paths: ['a.txt', 'b.txt'] });
  await h.latestAsk('previewDiscard').answer([]);
  await settle();
  await h.latestAsk('discard').answer({ id: 'abc123', notKept: [] });
  h.tell('recovery', { type: 'UNDO_DISCARD' });
  await h.latestAsk('restoreDiscarded').answer({ restored: ['a.txt'], left: ['b.txt'] });
  await h.refresh().answer(statusOf({ branch: 'topic', files: [{ path: 'b.txt', status: 'modified', staged: false }] }));
  await h.refresh().refuse('Not trusted.', { kind: 'git', code: 'untrusted', trust });
  return h;
}

it('keeps what it holds when the surface starts again over the same folder', async () => {
  const h = await held();

  h.startOver('/work/one');

  expect(h.part('recovery').data.discardLeft).toEqual(['b.txt']);
  expect(h.open().data).toMatchObject({ status: { branch: 'topic' }, failure: { message: 'Not trusted.', trust } });
});

it('drops the refusal and the discard of one folder when the surface starts over another', async () => {
  const h = await held();

  h.startOver('/work/two');

  expect(h.open().data).toMatchObject({ directory: '/work/two', status: null, files: [], failure: null, isStatusAwaited: true });
  expect(h.part('recovery').data).toMatchObject({ discardLeft: [], lastDiscard: null });
  expect(h.part('remotes').data.branches).toEqual([]);
  expect(h.part('history').data.commits).toEqual([]);
});
