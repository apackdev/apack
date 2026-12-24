// What the search across everything finds in the browser: bookmarks, and pages that were visited
import { expect, it } from 'vitest';
import type { SearchHit } from '@apackdev/sdk/define';
import { create, now } from '#generated/ears.ts';
import { startBrowser } from '../../../_support/browser.ts';

const HOUR = 3_600_000;
const visited = (url: string, title = '', visits = 1) =>
  create('BrowserVisit', { key: url, url, title, icon: '', visits, typed: 0, visitedAt: now() - HOUR });

async function start() {
  const { app, run } = await startBrowser();
  const search = async (text: string, limit = 10) => {
    const found = await app.ask('browser', 'search', { text, limit });
    if (!found.ok) throw new Error(found.failure.message);
    return found.value as SearchHit[];
  };
  return { run, search, titles: async (text: string, limit?: number) => (await search(text, limit)).map(({ title }) => title) };
}

it('has the bookmarks first, then the pages visited, each once and the likeliest first', async () => {
  const { run, search, titles } = await start();
  await run('bookmark', { url: 'https://travel.example/', title: 'Maps of anywhere', icon: '' });
  await run('bookmark', { url: 'https://www.maps.example/', title: 'Maps', icon: '' });
  await run('bookmark', { url: 'https://other.example/', title: 'Something else', icon: '' });
  visited('https://maps.example', 'Maps, as it was visited', 9);
  visited('https://news.example/maps', 'The news', 2);
  visited('https://news.example/maps/old', 'The old news');

  expect(await titles('maps')).toEqual(['Maps', 'Maps of anywhere', 'The news', 'The old news']);
  expect(await titles(' MAPS ', 3)).toEqual(['Maps', 'Maps of anywhere', 'The news']);
  expect((await search('maps'))[0]).toEqual({
    id: 'https://maps.example',
    title: 'Maps',
    detail: 'maps.example/',
    open: { type: 'SHOW', url: 'https://www.maps.example/' },
  });
});

it('has a page that never said its title by its address', async () => {
  const { search } = await start();
  visited('https://quiet.example/page');
  expect(await search('quiet')).toEqual([
    { id: 'https://quiet.example/page', title: 'quiet.example/page', open: { type: 'SHOW', url: 'https://quiet.example/page' } },
  ]);
});

it('has nothing before something is typed: what was looked at last is nobody else’s to see', async () => {
  const { run, titles } = await start();
  await run('bookmark', { url: 'https://kept.example/', title: 'Kept', icon: '' });
  visited('https://quiet.example/page');
  expect(await titles('  ')).toEqual([]);
});
