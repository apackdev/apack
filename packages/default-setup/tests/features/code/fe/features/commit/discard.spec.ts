// A discard is asked about first, with what of it can't be brought back. The panel then offers to undo the last discard
// that kept what it removed, and says what an undo left alone.
import { expect, it } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { startCommit, type CommitHarness } from './_support/commit.ts';

const sent = (h: CommitHarness) => h.made.map(({ event }) => event);

async function discarded(h: CommitHarness, paths: string[], kept: { id?: string; notKept: string[] }) {
  h.tell('recovery', { type: 'DISCARD', paths });
  await h.latestAsk('previewDiscard').answer(kept.notKept);
  await settle();
  await h.latestAsk('discard').answer(kept);
}

it('says what cannot be brought back before anything is discarded, and discards what the person then agrees to', async () => {
  const h = startCommit();

  h.tell('recovery', { type: 'DISCARD', paths: ['big/', 'a.txt'] });
  expect(sent(h)).toEqual([{ type: 'previewDiscard', directory: '/work/one', paths: ['big/', 'a.txt'] }]);
  await h.latestAsk('previewDiscard').answer(['big/video.bin']);

  const [asked] = h.prompts.confirmations;
  expect(asked).toMatchObject({ title: 'Discard changes?', danger: true });
  expect(asked!.text).toContain('Unstaged changes to 2 files will be discarded');
  expect(asked!.text).toContain('kept for 14 days, and Undo restores it');
  expect(asked!.text).toContain("This file is too large to keep a copy of and can't be restored:\n• big/video.bin");

  await settle();
  expect(sent(h).at(-1)).toEqual({ type: 'discard', directory: '/work/one', paths: ['big/', 'a.txt'] });
});

it('discards nothing where the person refuses', async () => {
  const h = startCommit({ confirm: false });
  h.tell('recovery', { type: 'DISCARD', paths: ['a.txt'] });
  await h.latestAsk('previewDiscard').answer([]);
  await settle();

  expect(h.prompts.confirmations).toHaveLength(1);
  expect(h.asksOf('discard')).toEqual([]);
});

it('promises no way back for a file too large to keep a copy of', async () => {
  const h = startCommit();
  h.tell('recovery', { type: 'DISCARD', paths: ['video.bin'] });
  await h.latestAsk('previewDiscard').answer(['video.bin']);

  expect(h.prompts.confirmations[0]!.text).not.toContain('Undo');
  expect(h.prompts.confirmations[0]!.text).toContain('• video.bin');
});

it('offers to undo a discard that kept something, and asks for it to be put back by its id', async () => {
  const h = startCommit();

  await discarded(h, ['a.txt', 'b.txt'], { id: 'abc123', notKept: ['huge.bin'] });
  expect(h.part('recovery').data.lastDiscard).toEqual({ id: 'abc123', paths: ['a.txt', 'b.txt'], notKept: ['huge.bin'] });

  h.tell('recovery', { type: 'UNDO_DISCARD' });
  expect(sent(h)).toContainEqual({ type: 'restoreDiscarded', directory: '/work/one', id: 'abc123' });
});

it('keeps the offer it has when a later discard kept nothing', async () => {
  const h = startCommit();
  await discarded(h, ['a.txt'], { id: 'abc123', notKept: [] });

  await discarded(h, ['gone.txt'], { notKept: [] });

  expect(h.part('recovery').data.lastDiscard?.id).toBe('abc123');
});

it('drops the offer once undone, and says what was left alone until that is dismissed', async () => {
  const h = startCommit();
  await discarded(h, ['a.txt', 'b.txt'], { id: 'abc123', notKept: [] });

  h.tell('recovery', { type: 'UNDO_DISCARD' });
  await h.latestAsk('restoreDiscarded').answer({ restored: ['a.txt'], left: ['b.txt'] });
  expect(h.part('recovery').data).toMatchObject({ lastDiscard: null, discardLeft: ['b.txt'] });

  h.tell('recovery', { type: 'DISMISS_DISCARD' });
  expect(h.part('recovery').data.discardLeft).toEqual([]);
});

it('leaves the offer for a newer discard when an older one is answered as put back', async () => {
  const h = startCommit();
  await discarded(h, ['a.txt'], { id: 'older', notKept: [] });
  h.tell('recovery', { type: 'UNDO_DISCARD' });
  await discarded(h, ['b.txt'], { id: 'newer', notKept: [] });

  await h.latestAsk('restoreDiscarded').answer({ restored: ['a.txt'], left: [] });

  expect(h.part('recovery').data.lastDiscard?.id).toBe('newer');
});
