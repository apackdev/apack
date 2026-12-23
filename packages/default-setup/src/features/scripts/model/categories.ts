// The groups that scripts are listed in. One is there for as long as a script says it is in it.
import type { TagNumber } from '@apackdev/ui/design/Badge';

/** The colours a category can have, by the number of each and the name a person knows it by */
export const TAG_NAMES: Readonly<Record<TagNumber, string>> = {
  1: 'Blue',
  2: 'Orange',
  3: 'Purple',
  4: 'Green',
  5: 'Red',
  6: 'Teal',
  7: 'Yellow',
  8: 'Pink',
  9: 'Gray',
};

/** The colour of a category: the one the user gave it, or else one that goes by its name, the same each time */
export function tagOf(category: string, given: Readonly<Record<string, number>>): TagNumber {
  const byName = Array.from(category).reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)!) % 9973, 7);
  return (given[category] ?? (byName % 9) + 1) as TagNumber;
}
