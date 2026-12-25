// What a list of files tells of each, and the orders it can be in. Its folders come first in all of them.
import type { DiskEntry } from '../disk.ts';

const byWord = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** What kind of file it is, in a word: `Markdown`, `PNG` */
export function kindInWords({ name, kind }: DiskEntry): string {
  if (kind === 'folder') return 'Folder';
  if (kind === 'markdown') return 'Markdown';
  if (kind === 'text') return 'Text';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toUpperCase() : 'File';
}

const COMPARE = {
  name: (a, b) => byWord.compare(a.name, b.name),
  kind: (a, b) => byWord.compare(kindInWords(a), kindInWords(b)),
  size: (a, b) => (a.size ?? 0) - (b.size ?? 0),
  changed: (a, b) => (a.changedAt ?? 0) - (b.changedAt ?? 0),
} satisfies Record<string, (a: DiskEntry, b: DiskEntry) => number>;

export interface FileOrder {
  by: keyof typeof COMPARE;
  isDescending: boolean;
}

export const inOrder = (entries: readonly DiskEntry[], { by, isDescending }: FileOrder): DiskEntry[] =>
  entries.toSorted(
    (a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || (isDescending ? COMPARE[by](b, a) : COMPARE[by](a, b)),
  );

/** The order a press on one of them asks for: the latest and the largest come first, and the other way round when it is pressed again */
export const pressed = (order: FileOrder, by: FileOrder['by']): FileOrder => ({
  by,
  isDescending: order.by === by ? !order.isDescending : by === 'size' || by === 'changed',
});
