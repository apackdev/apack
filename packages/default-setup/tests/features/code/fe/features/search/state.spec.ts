// The search without a window: when it is made, what of the one before it is there meanwhile, and how it ends.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SearchResult } from '#features/code/be/types.ts';
import { searchState } from '#features/code/fe/features/search/state.ts';
import { handClock } from '../../../../../_support/hand-clock.ts';
import { startMachine } from '../../_support/asks.ts';

const time = handClock('2026-12-24T09:00');
const startSearch = () => startMachine(searchState, { clock: time.clock });
let h: ReturnType<typeof startSearch>;

beforeEach(() => {
  h = startSearch();
  h.send({ type: 'CODE_STARTED', baseDirectory: '/work' });
});
afterEach(() => h.stop());

const data = () => h.read().data;
const type = (query: string) => h.send({ type: 'search.TYPE', query });
const searches = () => h.asksOf('searchFiles');
const searched = () => searches().map(({ event }) => event.query);
const found = () => data().results.map(({ path }) => path);
const inFile = (path: string): SearchResult => ({
  path,
  matches: [{ line: 1, column: 1, lineText: 'needle', ranges: [{ start: 0, end: 6 }] }],
});
/** Has the search that goes on find something in these files, which its window takes on the next turn */
async function finds(...paths: string[]): Promise<void> {
  for (const path of paths) h.latestAsk('searchFiles').tell(inFile(path));
  await new Promise(setImmediate);
}
/** Searches for something, which is found in these files */
async function find(query: string, ...paths: string[]): Promise<void> {
  h.send({ type: 'search.START', query });
  await finds(...paths);
  await h.latestAsk('searchFiles').answer({ complete: true });
}

describe('when it is made', () => {
  it('is once nothing more is typed, or changed of how it searches', () => {
    type('n');
    time.pass(299);
    type('ne');
    time.pass(299);
    h.send({ type: 'search.UPDATE_OPTIONS', options: { caseSensitive: true } });
    time.pass(299);
    expect(h.made).toEqual([]);
    expect(data()).toMatchObject({ query: 'ne', options: { caseSensitive: true } });
    time.pass(1);

    const options = { includePattern: '', excludePattern: '', caseSensitive: true, wholeWord: false, useRegex: false };
    expect(h.made.map(({ event }) => event)).toEqual([{ type: 'searchFiles', folder: '/work', query: 'ne', ...options }]);
  });

  it('is at once when it is asked for, for what is in the box or for a text from elsewhere, and the one before it stops', () => {
    type('needle');
    h.send({ type: 'search.START' });
    expect(searched()).toEqual(['needle']);
    h.send({ type: 'search.START', query: 'selected' });
    expect([data().query, searched()]).toEqual(['selected', ['needle', 'selected']]);
    expect(searches().map(({ stopped }) => stopped)).toEqual([true, false]);
    time.pass(300);
    expect(searched(), 'and not once more for what was typed').toHaveLength(2);
  });

  it('is not with nothing in the box, or in no folder', async () => {
    h.send({ type: 'search.UPDATE_OPTIONS', options: { useRegex: true } });
    expect(h.read().at, 'and none is said to be coming').toBe('idle');
    h.send({ type: 'search.START' });
    h.send({ type: 'search.DIRECTORY_CHANGED', baseDirectory: '' });
    h.send({ type: 'search.START', query: 'needle' });
    time.pass(300);
    expect([h.read().at, searched()]).toEqual(['idle', []]);
  });

  it('is again in another folder, and nothing found in the one before is there', async () => {
    await find('needle', '/work/a.ts');
    h.send({ type: 'search.DIRECTORY_CHANGED', baseDirectory: '/other' });
    expect(found()).toEqual([]);
    expect(h.latestAsk('searchFiles').event).toMatchObject({ folder: '/other', query: 'needle' });
  });
});

describe('what was found', () => {
  it('is there until the next search has found something, or has found nothing', async () => {
    await find('needle', '/work/a.ts', '/work/b.ts');
    h.send({ type: 'search.SET_FOLDED', paths: ['/work/a.ts'] });

    type('needles');
    expect([found(), data().foldedPaths]).toEqual([['/work/a.ts', '/work/b.ts'], ['/work/a.ts']]);
    time.pass(300);
    expect(found()).toHaveLength(2);
    await finds('/work/c.ts');
    expect([found(), data().foldedPaths], 'its own, and none of them folded').toEqual([['/work/c.ts'], []]);
    await finds('/work/a.ts');
    expect(found()).toEqual(['/work/c.ts', '/work/a.ts']);
    await h.latestAsk('searchFiles').answer({ complete: true });
    expect([h.read().at, found()]).toEqual(['idle', ['/work/c.ts', '/work/a.ts']]);

    await find('nowhere');
    expect(found()).toEqual([]);
  });

  it('is gone as soon as the box is empty, whose search is made no more', async () => {
    await find('needle', '/work/a.ts');
    type('needles');
    type('');
    expect([h.read().at, found()]).toEqual(['idle', []]);
    time.pass(300);
    expect(searched()).toEqual(['needle']);
  });

  it('says whether there is more', async () => {
    h.send({ type: 'search.START', query: 'e' });
    await finds('/work/a.ts');
    await h.latestAsk('searchFiles').answer({ complete: false });
    expect(data().isComplete).toBe(false);
    await find('needle', '/work/a.ts');
    expect(data().isComplete).toBe(true);
  });
});

describe('one that ends before its end', () => {
  it('says why, until there is another', async () => {
    await find('needle', '/work/a.ts');
    h.send({ type: 'search.START', query: '(' });
    await h.latestAsk('searchFiles').refuse('unclosed group', { kind: 'search' });
    expect([found(), data().failure]).toEqual([[], { kind: 'search', message: 'unclosed group' }]);

    type('()');
    expect(data().failure, 'it is still so of what is on the page').not.toBeNull();
    time.pass(300);
    await finds('/work/a.ts');
    expect(data().failure).toBeNull();
  });

  it('is made again once a window is back that was cut off, but not one that can’t be made', async () => {
    h.send({ type: 'search.START', query: 'needle' });
    await h.latestAsk('searchFiles').refuse('The window was cut off', { kind: 'disconnected' });
    expect(h.read().at).toBe('idle');
    h.send({ type: 'CODE_STARTED', baseDirectory: '/work' });
    expect(searched()).toEqual(['needle', 'needle']);

    await h.latestAsk('searchFiles').refuse('unclosed group', { kind: 'search' });
    h.send({ type: 'CODE_STARTED', baseDirectory: '/work' });
    expect(searched()).toHaveLength(2);
  });

  it('leaves alone what was found when the window is back in the same folder', async () => {
    await find('needle', '/work/a.ts');
    h.send({ type: 'CODE_STARTED', baseDirectory: '/work' });
    expect([found(), searched()]).toEqual([['/work/a.ts'], ['needle']]);
  });
});
