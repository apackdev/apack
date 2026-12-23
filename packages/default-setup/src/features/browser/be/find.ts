// What the search across everything finds here: the bookmarks, and the pages that were visited.
import type { SearchArgs, SearchHit } from '@apackdev/sdk/define';
import { now, query } from '#generated/ears.ts';
import { pageKey, shownAddress } from '../address.ts';
import { fitOf, suggestPages } from './visits.ts';

/**
 * The pages with these words in their address or title: the bookmarks first, then those visited, the likeliest first. With
 * no words yet, none: what someone looked at last isn't for everybody who sees the palette open
 */
export function findPages({ text, limit }: SearchArgs): SearchHit[] {
  const typed = text.trim();
  if (typed === '') return [];
  const bookmarks = query('BrowserBookmark')
    .pick(['url', 'title'])
    .map((page) => ({ page, fit: fitOf(page, typed) }))
    .filter(({ fit }) => fit > 0)
    .sort((one, other) => other.fit - one.fit)
    .map(({ page }) => page);
  const found = new Map<string, { url: string; title: string }>();
  for (const page of [...bookmarks, ...suggestPages(typed, now(), limit)]) {
    const key = pageKey(page.url);
    if (!found.has(key)) found.set(key, page);
  }
  return [...found].slice(0, limit).map(([id, { url, title }]) => {
    const address = shownAddress(url);
    return { id, title: title || address, ...(title && { detail: address }), open: { type: 'SHOW', url } };
  });
}
