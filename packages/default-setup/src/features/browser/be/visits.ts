// The pages that were visited, one row for each however often it was, and what of them fits an address being typed.
import { create, query, write } from '#generated/ears.ts';
import { isLasting, pageKey, shownAddress } from '../address.ts';

/** How many pages are remembered. Those visited longest ago are forgotten for the ones after. */
const REMEMBERED = 5000;
const SUGGESTED = 8;

/** What a page says of itself; what it hasn't said is left out */
export interface PageLooks {
  title?: string;
  icon?: string;
}

export interface Suggestion extends Required<PageLooks> {
  url: string;
}

const visitOf = (url: string) => query('BrowserVisit').where('key', pageKey(url)).pickOne();

/** Counts a visit to a page, whose address was typed or was gone to from another page */
export function countVisit(url: string, isTyped: boolean, visitedAt: number): void {
  if (!isLasting(url)) return;
  const typed = isTyped ? 1 : 0;
  const known = visitOf(url);
  if (!known) {
    create('BrowserVisit', { key: pageKey(url), url, title: '', icon: '', visits: 1, typed, visitedAt });
    forgetOldest();
    return;
  }
  write(known.id).setMany({
    // Of a page's addresses the whole one is kept, which is the longest
    ...(url.length > known.url.length && { url }),
    visits: known.visits + 1,
    typed: known.typed + typed,
    visitedAt,
  });
}

/** Keeps what a visited page says of itself, which it says after it was gone to */
export function describeVisit(url: string, looks: PageLooks): void {
  const known = visitOf(url);
  if (known) write(known.id).setMany(looks);
}

function forgetOldest(): void {
  const excess = query('BrowserVisit').count() - REMEMBERED;
  if (excess <= 0) return;
  for (const id of query('BrowserVisit').orderBy('visitedAt').limit(excess).ids()) write(id).destroy();
}

export function forgetVisits(): void {
  for (const id of query('BrowserVisit').ids()) write(id).destroy();
}

/** The visited pages whose address or title has what is typed in it, the likeliest first */
export function suggestPages(typed: string, now: number, limit = SUGGESTED): Suggestion[] {
  return query('BrowserVisit')
    .pick(['url', 'title', 'icon', 'visits', 'typed', 'visitedAt'])
    .map((page) => ({ page, score: fitOf(page, typed) * (page.visits + page.typed) * recency(now - page.visitedAt) }))
    .filter(({ score }) => score > 0)
    .sort((one, other) => other.score - one.score)
    .slice(0, limit)
    .map(({ page: { url, title, icon } }) => ({ url, title, icon }));
}

/** How well a page fits what is typed: best by the start of its address, then by any of it, then by its title. 0 is not at all */
export function fitOf({ url, title }: { url: string; title: string }, typed: string): number {
  const text = shownAddress(typed.trim()).toLowerCase();
  if (text === '') return 0;
  const address = shownAddress(url).toLowerCase();
  if (address.startsWith(text)) return 2;
  if (address.includes(text)) return 1;
  return title.toLowerCase().includes(text) ? 0.8 : 0;
}

const HOUR = 3_600_000;
/** What a visit still counts for, by how long ago it was */
const RECENCY = [
  { within: 4 * HOUR, counts: 1 },
  { within: 24 * HOUR, counts: 0.7 },
  { within: 7 * 24 * HOUR, counts: 0.5 },
  { within: 30 * 24 * HOUR, counts: 0.3 },
];
const recency = (age: number): number => RECENCY.find(({ within }) => age < within)?.counts ?? 0.1;
