// The pages that were visited: one row for each, never more than so many, and what the address bar suggests from them
import { expect, it } from 'vitest';
import { create, query, transact } from '#generated/ears.ts';
import { startBrowser } from '../../../_support/browser.ts';

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

const visited = (url: string, visit: { title?: string; visits?: number; typed?: number; hoursAgo?: number } = {}) => {
  const { title = '', visits = 1, typed = 0, hoursAgo = 1 } = visit;
  create('BrowserVisit', { key: url, url, title, icon: '', visits, typed, visitedAt: NOW - hoursAgo * HOUR });
};

it('counts the visits to a page by any of its addresses, and keeps what it said of itself', async () => {
  const { run } = await startBrowser();
  const id = await run('open', { window: 'main' });
  const goTo = (url: string, visit: 'typed' | 'followed') => run('page', { id, url, title: '', icon: '', visit });

  await goTo('https://example.com', 'typed');
  await run('page', { id, title: 'Example' });
  await run('page', { id, icon: 'icon' });
  await goTo('https://www.example.com/', 'followed');

  expect(query.of('BrowserVisit').all(['url', 'title', 'icon', 'visits', 'typed'])).toMatchObject([
    { url: 'https://www.example.com/', title: 'Example', icon: 'icon', visits: 2, typed: 1 },
  ]);
});

it('counts no visit to an address that failed, nor to one that leads nowhere again', async () => {
  const { run } = await startBrowser();
  const id = await run('open', { window: 'main' });
  await run('page', { id, url: 'https://no-such-site.example/' });
  await run('page', { id, url: 'about:blank', visit: 'followed' });
  await run('page', { id, url: 'data:text/html,hi', visit: 'typed' });

  expect(query.of('BrowserVisit').count()).toBe(0);
});

it('suggests the page whose address begins with what is typed, then has it, then whose title has it', async () => {
  const { read } = await startBrowser();
  visited('https://news.example/maps');
  visited('https://www.maps.example/');
  visited('https://travel.example/', { title: 'Maps of anywhere' });
  visited('https://other.example/', { title: 'Something else' });

  const suggested = async (typed: string) => (await read('suggestions', { typed, now: NOW })).map(({ url }) => url);
  expect(await suggested('maps')).toEqual(['https://www.maps.example/', 'https://news.example/maps', 'https://travel.example/']);
  expect((await suggested('https://www.MAPS'))[0], 'however much of the address is typed').toBe('https://www.maps.example/');
  expect(await suggested('  '), 'nothing is typed').toEqual([]);
  expect(await suggested('https://'), 'nothing of an address is typed yet').toEqual([]);
});

it('puts pages gone to often, lately, or by their address first, and suggests eight at most', async () => {
  const { read } = await startBrowser();
  visited('https://a.example/once');
  visited('https://a.example/often', { visits: 5 });
  visited('https://a.example/typed', { visits: 5, typed: 3 });
  visited('https://a.example/long-ago', { visits: 9, hoursAgo: 24 * 60 });
  const suggested = async () => (await read('suggestions', { typed: 'a.ex', now: NOW })).map(({ url }) => url.split('/').at(-1));
  expect(await suggested()).toEqual(['typed', 'often', 'once', 'long-ago']);

  for (let i = 0; i < 9; i++) visited(`https://a.example/${i}`);
  expect(await suggested()).toHaveLength(8);
});

it('remembers five thousand pages, and forgets the one visited longest ago for the next', async () => {
  const { run } = await startBrowser();
  transact(() => {
    for (let page = 0; page < 5000; page++) visited(`https://example.com/${page}`, { hoursAgo: page === 1234 ? 9999 : 1 + page / 5000 });
  });

  const id = await run('open', { window: 'main' });
  await run('page', { id, url: 'https://example.com/new', visit: 'followed' });

  expect(query.of('BrowserVisit').count()).toBe(5000);
  expect(query.of('BrowserVisit').where('url', 'https://example.com/1234').count()).toBe(0);

  await run('forgetVisits');
  expect(query.of('BrowserVisit').count()).toBe(0);
});
