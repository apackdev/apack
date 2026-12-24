// How scripts and flows are found by what was typed: in their lists, and in the app's search.
import type { SearchArgs, SearchHit } from '@apackdev/sdk/define';

/** Whether every word that was typed is somewhere in these texts */
export function hasWords(typed: string, ...texts: readonly (string | undefined)[]): boolean {
  const text = texts.join(' ').toLowerCase();
  return typed
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** What the app's search finds, those with every word in their name first. Each opens at `place` of its page */
export function searchHits(
  items: readonly { id: string; label: string; description?: string; category?: string }[],
  { text, limit }: SearchArgs,
  place: string,
): SearchHit[] {
  const found = items.filter(({ label, description, category }) => hasWords(text, label, description, category));
  const isNamed = ({ label }: { label: string }) => hasWords(text, label);
  return [...found.filter(isNamed), ...found.filter((item) => !isNamed(item))].slice(0, limit).map(({ id, label, description }) => ({
    id,
    title: label,
    ...(description && { detail: description }),
    open: { type: 'PAGE.GO', name: place, params: { id } },
  }));
}
