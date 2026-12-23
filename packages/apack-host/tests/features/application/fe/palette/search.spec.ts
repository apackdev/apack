// Every source is asked at once and shown as it answers, whatever the others do.
import { expect, it } from 'vitest';
import type { SearchHit } from '@apackdev/sdk/define';
import { createSearch, type SearchSource, type SourceAnswer } from '../../../../../src/features/application/fe/palette/search.ts';

const PAGES: SearchSource = { ref: 'core/pages', label: 'Pages' };
const THREADS: SearchSource = { ref: 'core/threads', label: 'Threads' };
const hit = (id: string): SearchHit => ({ id, title: id, open: { type: 'OPEN_ENTITY', id } });

/** A search whose sources answer when the test says so */
function start() {
  const asks: {
    ref: string;
    text: string;
    signal: AbortSignal;
    answer(...ids: string[]): Promise<void>;
    fail(message: string): Promise<void>;
  }[] = [];
  let shown: readonly SourceAnswer[] = [];
  const search = createSearch(
    ({ ref }, { text }, signal) =>
      new Promise((resolve) => {
        const settle = (outcome: Parameters<typeof resolve>[0]) => (resolve(outcome), new Promise<void>((done) => setImmediate(done)));
        asks.push({
          ref,
          text,
          signal,
          answer: (...ids) => settle({ ok: true, value: ids.map(hit) }),
          fail: (message) => settle({ ok: false, failure: { message } }),
        });
      }),
    (answers) => (shown = answers),
  );
  return {
    look: (text: string, sources = [PAGES, THREADS]) => search.look(sources, { text, limit: 5 }),
    stop: () => search.stop(),
    /** The last time a source was asked */
    asked: (source: SearchSource) => asks.findLast(({ ref }) => ref === source.ref)!,
    found: () => shown.flatMap(({ source, hits }) => (hits.length > 0 ? [`${source.label}: ${hits.map(({ id }) => id).join(', ')}`] : [])),
    looking: () => shown.filter(({ isLooking }) => isLooking).map(({ source }) => source.label),
    failed: () => shown.flatMap(({ source, failed }) => (failed === undefined ? [] : [`${source.label}: ${failed}`])),
  };
}

it('asks them all at once and shows each as it answers, in their own order', async () => {
  const search = start();
  search.look('plan');
  expect([search.asked(PAGES).text, search.asked(THREADS).text]).toEqual(['plan', 'plan']);
  expect(search.looking()).toEqual(['Pages', 'Threads']);

  await search.asked(THREADS).answer('THR-1');
  expect(search.found()).toEqual(['Threads: THR-1']);
  expect(search.looking()).toEqual(['Pages']);

  await search.asked(PAGES).answer('NOT-1', 'NOT-2');
  expect(search.found()).toEqual(['Pages: NOT-1, NOT-2', 'Threads: THR-1']);
  expect(search.looking()).toEqual([]);
});

it('drops an answer to an older text, which was told that nobody waits for it', async () => {
  const search = start();
  search.look('pl');
  const older = search.asked(PAGES);
  search.look('plan');
  expect(older.signal.aborted).toBe(true);

  await search.asked(PAGES).answer('NOT-2');
  await older.answer('NOT-1');
  expect(search.found()).toEqual(['Pages: NOT-2']);
});

it('keeps what was found until the next answer while the same text is typed on, and not for another', async () => {
  const search = start();
  search.look('pla');
  await search.asked(PAGES).answer('NOT-1');
  search.look('plan');
  expect(search.found()).toEqual(['Pages: NOT-1']);
  search.look('pl');
  expect(search.found()).toEqual(['Pages: NOT-1']);

  search.look('budget');
  expect(search.found()).toEqual([]);

  await search.asked(PAGES).answer('NOT-3');
  search.look('');
  expect(search.found()).toEqual([]);
});

it('names a source that fails once, for as long as it does, and shows the others', async () => {
  const search = start();
  search.look('p');
  await search.asked(PAGES).fail('The index is being built');
  await search.asked(THREADS).answer('THR-1');
  expect(search.failed()).toEqual(['Pages: The index is being built']);
  expect(search.found()).toEqual(['Threads: THR-1']);

  search.look('pl');
  expect(search.failed()).toEqual(['Pages: The index is being built']);
  await search.asked(PAGES).answer('NOT-1');
  expect(search.failed()).toEqual([]);
});

it('takes a source that throws for one that failed', async () => {
  let shown: readonly SourceAnswer[] = [];
  createSearch(
    () => Promise.reject(new Error('gone')),
    (answers) => (shown = answers),
  ).look([PAGES], { text: 'p', limit: 5 });
  await new Promise((done) => setImmediate(done));
  expect(shown).toMatchObject([{ source: PAGES, isLooking: false, hits: [], failed: 'gone' }]);
});

it('forgets a source that is no longer among them, and everything once it stops', async () => {
  const search = start();
  search.look('plan');
  await search.asked(PAGES).answer('NOT-1');
  await search.asked(THREADS).answer('THR-1');
  search.look('plan', [THREADS]);
  expect(search.found()).toEqual(['Threads: THR-1']);

  const { signal } = search.asked(THREADS);
  search.stop();
  expect(signal.aborted).toBe(true);
  await search.asked(THREADS).answer('THR-2');
  expect(search.found()).toEqual([]);
});
