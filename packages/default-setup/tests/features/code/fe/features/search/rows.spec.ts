// The rows of what a search found: which are made, from where a line is shown, and which stay the same ones
import { expect, it } from 'vitest';
import type { SearchMatch, SearchResult } from '#features/code/be/types.ts';
import { createRows, type FoundNode } from '#features/code/fe/features/search/rows.ts';

const line = (number: number, lineText: string, found = 'needle'): SearchMatch => {
  const ranges = [...lineText.matchAll(new RegExp(found, 'g'))].map(({ index }) => ({ start: index, end: index + found.length }));
  return { line: number, column: ranges[0]!.start + 1, lineText, ranges };
};
const file = (path: string, ...matches: SearchMatch[]): SearchResult => ({ path, matches });
const lines = (count: number) => Array.from({ length: count }, (_, index) => line(index + 1, 'needle'));

const shown = (rows: FoundNode[]) => rows.map(({ name, children }) => [name, ...children!.map((child) => child.name)]);
/** What is marked of a row, as it is written there */
const marked = ({ name, data }: FoundNode) => (data.kind === 'line' ? data.ranges.map(([start, end]) => name.slice(start, end)) : []);

it('are the files with their lines, and count each place that was found', () => {
  const rows = createRows()(
    [file('/work/src/a.ts', line(3, 'a needle, needle'), line(7, 'needle')), file('/work/b.ts', line(1, 'needle'))],
    new Set(),
    100,
  );
  expect(shown(rows)).toEqual([
    ['a.ts', 'a needle, needle', 'needle'],
    ['b.ts', 'needle'],
  ]);
  expect(rows.map(({ data }) => data.kind === 'file' && data.count)).toEqual([3, 1]);
  expect(rows[0]!.children!.map(marked)).toEqual([['needle', 'needle'], ['needle']]);
  expect(new Set(rows.flatMap(({ id, children }) => [id, ...children!.map((child) => child.id)])).size, 'each has its own id').toBe(5);
});

it('begin where the text of a line does, or with a word shortly before what was found far into it', () => {
  const far = `const everything = [${'something, '.repeat(9)}needle, more]`;
  const packed = `${'x'.repeat(99)}needle`;
  const [{ children }] = createRows()(
    [file('/a.ts', line(1, '      a needle'), line(2, far), line(3, '\t needle'), line(4, packed))],
    new Set(),
    100,
  );
  expect(children!.map(({ name }) => name)).toEqual([
    'a needle',
    '…something, something, needle, more]',
    'needle',
    `…${'x'.repeat(24)}needle`,
  ]);
  expect(children!.map(marked)).toEqual([['needle'], ['needle'], ['needle'], ['needle']]);
});

it('mark what was found in the space a line begins with', () => {
  const [{ children }] = createRows()([file('/a.ts', line(1, '    a', '  '))], new Set(), 100);
  expect(children!.map(marked)).toEqual([['  ', '  ']]);
});

it('are as many as are asked for, of which a folded file is one', () => {
  const results = [file('/a.ts', ...lines(4)), file('/b.ts', ...lines(4)), file('/c.ts', ...lines(4))];
  const drawn = (folded: string[], most: number) =>
    shown(createRows()(results, new Set(folded), most)).map(([name, ...under]) => [name, under.length]);
  expect(drawn([], 7)).toEqual([
    ['a.ts', 4],
    ['b.ts', 2],
  ]);
  expect(drawn(['/a.ts'], 7)).toEqual([
    ['a.ts', 4],
    ['b.ts', 4],
    ['c.ts', 1],
  ]);
});

it('are the same ones as more is found', () => {
  const rowsOf = createRows();
  const first = file('/a.ts', ...lines(2));
  const [before] = rowsOf([first], new Set(), 100);
  const after = rowsOf([first, file('/b.ts', ...lines(1))], new Set(), 100);
  expect(after[0]).toBe(before);
});
