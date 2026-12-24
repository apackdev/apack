// Which of the names in a list are meant by what was typed, the likeliest first.

/** Something that is found by its name */
export interface RankedItem {
  readonly key: string;
  readonly title: string;
  /** What it is listed under. Its words find it too: `browser tab` finds the browser's `New tab` */
  readonly label?: string;
}

/** Punctuation begins words as a space does: `Tab: close`, `side-panel` */
const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How well a name answers the words: 4 it is them, 3 it begins with them, 2 each begins a word of it, 1 each is somewhere in it, 0 not */
function matchOf({ title, label = '' }: RankedItem, typed: string, words: readonly string[]): number {
  const name = title.toLowerCase();
  if (name === typed) return 4;
  if (name.startsWith(typed)) return 3;
  const own = [...wordsOf(title), ...wordsOf(label)];
  if (words.every((word) => own.some((candidate) => candidate.startsWith(word)))) return 2;
  const everything = `${name} ${label.toLowerCase()}`;
  return words.every((word) => everything.includes(word)) ? 1 : 0;
}

/**
 * The items every typed word is found in, best match first; among equals the most used, and then as they came. With nothing
 * typed it is all of them.
 */
export function rank<T extends RankedItem>(items: readonly T[], text: string, weight: (key: string) => number): T[] {
  const typed = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const words = typed.split(' ').filter(Boolean);
  return items
    .map((item) => ({ item, match: matchOf(item, typed, words), weight: weight(item.key) }))
    .filter(({ match }) => match > 0)
    .sort((a, b) => b.match - a.match || b.weight - a.weight)
    .map(({ item }) => item);
}
