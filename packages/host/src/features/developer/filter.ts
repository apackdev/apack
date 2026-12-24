// What a person types to find lines of a log and rows of the database, in one grammar for both. The words are looked for
// anywhere and all have to be there; `-word` leaves out, `flows|threads` takes either, quotes hold a space, and
// `source:flows` looks in one field.

/** One thing that has to be there, or must not be */
interface FilterTerm {
  /** Any of these, in small letters */
  readonly words: readonly string[];
  /** The field it is looked for in, everywhere without one */
  readonly field?: string;
  readonly isLeftOut: boolean;
}

export type TextFilter = readonly FilterTerm[];

/** `text` as a filter. A `name:` in front of a word is a field when it is one of `fields`, and part of the word otherwise */
export function parseFilter(text: string, fields: readonly string[] = []): TextFilter {
  const terms: FilterTerm[] = [];
  for (const [, minus, term] of text.matchAll(/(-?)((?:"[^"]*"?|[^\s"])+)/g)) {
    // A dash alone is a word somebody has yet to type
    if (term === '-') continue;
    const name = term.slice(0, term.indexOf(':'));
    const field = term.includes(':') ? fields.find((each) => each.toLowerCase() === name.toLowerCase()) : undefined;
    const value = field === undefined ? term : term.slice(name.length + 1);
    const words = (value.match(/(?:"[^"]*"?|[^|"])+/g) ?? []).map((word) => word.replaceAll('"', '').toLowerCase()).filter(Boolean);
    if (words.length > 0) terms.push({ words, ...(field !== undefined && { field }), isLeftOut: minus !== '' });
  }
  return terms;
}

/** Whether something passes `filter`. `textOf` answers what it says in small letters: all of it, or in one field */
export function passesFilter(filter: TextFilter, textOf: (field?: string) => string): boolean {
  return filter.every(({ words, field, isLeftOut }) => {
    const text = textOf(field);
    return words.some((word) => text.includes(word)) !== isLeftOut;
  });
}

/** Where `text` holds what `filter` asks for, each from one position up to another. `field` is the one the text is of */
export function filterMatches(filter: TextFilter, text: string, field?: string): [from: number, to: number][] {
  const words = filter.flatMap((term) => (term.isLeftOut || (term.field !== undefined && term.field !== field) ? [] : term.words));
  if (words.length === 0) return [];
  // The longest first, so `note` is marked whole where `no` is asked for too
  const pattern = words.sort((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return Array.from(text.matchAll(new RegExp(pattern.join('|'), 'gi')), (match) => [match.index, match.index + match[0].length]);
}
