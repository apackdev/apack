import type { Transaction } from '@tiptap/pm/state';

/** Where a letter of the text is after a change, and null once it was deleted */
export function placeAfter({ mapping }: Transaction, place: number | null): number | null {
  if (place === null) return null;
  const { pos, deletedAfter } = mapping.mapResult(place);
  return deletedAfter ? null : pos;
}
