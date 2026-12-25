// What a list of files tells of each of them, and the orders it can be in.
import { expect, it } from 'vitest';
import type { DiskEntry } from '#features/pages/disk.ts';
import { inOrder, kindInWords, pressed, type FileOrder } from '#features/pages/fe/file-order.ts';

const file = (name: string, kind: DiskEntry['kind'], more: Pick<DiskEntry, 'size' | 'changedAt'> = {}): DiskEntry => ({
  file: name,
  name,
  kind,
  path: `/disk/${name}`,
  ...more,
});
const FILES = [
  file('art', 'folder', { changedAt: 1 }),
  file('zoo', 'folder', { changedAt: 9 }),
  file('lost.md', 'markdown'),
  file('note 2.md', 'markdown', { size: 30, changedAt: 5 }),
  file('note 10.md', 'markdown', { size: 4, changedAt: 7 }),
  file('photo.png', 'other', { size: 900, changedAt: 2 }),
];
const listed = (order: FileOrder) => inOrder(FILES, order).map(({ name }) => name);

it('says in a word what each is, the ones no page is written in by their ending', () => {
  expect(FILES.map(kindInWords)).toEqual(['Folder', 'Folder', 'Markdown', 'Markdown', 'Markdown', 'PNG']);
  expect([file('a.TXT', 'text'), file('Makefile', 'other'), file('a.tar.gz', 'other')].map(kindInWords)).toEqual(['Text', 'File', 'GZ']);
});

it('puts them in the order that is asked for, folders first in each', () => {
  expect(listed({ by: 'name', isDescending: false })).toEqual(['art', 'zoo', 'lost.md', 'note 2.md', 'note 10.md', 'photo.png']);
  expect(listed({ by: 'name', isDescending: true })).toEqual(['zoo', 'art', 'photo.png', 'note 10.md', 'note 2.md', 'lost.md']);
  expect(listed({ by: 'kind', isDescending: true })).toEqual(['art', 'zoo', 'photo.png', 'lost.md', 'note 2.md', 'note 10.md']);
  expect(listed({ by: 'size', isDescending: true })).toEqual(['art', 'zoo', 'photo.png', 'note 2.md', 'note 10.md', 'lost.md']);
  expect(listed({ by: 'changed', isDescending: false })).toEqual(['art', 'zoo', 'lost.md', 'photo.png', 'note 2.md', 'note 10.md']);
});

it('has the latest and the largest first, and turns round when the same is pressed again', () => {
  const byName: FileOrder = { by: 'name', isDescending: false };
  expect(pressed(byName, 'size')).toEqual({ by: 'size', isDescending: true });
  expect(pressed(byName, 'changed')).toEqual({ by: 'changed', isDescending: true });
  expect(pressed(byName, 'kind')).toEqual({ by: 'kind', isDescending: false });
  expect(pressed(byName, 'name')).toEqual({ by: 'name', isDescending: true });
  expect(pressed({ by: 'size', isDescending: true }, 'size')).toEqual({ by: 'size', isDescending: false });
});
