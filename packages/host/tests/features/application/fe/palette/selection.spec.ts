// The row Enter chooses stays the one the person sees selected, whatever arrives.
import { expect, it } from 'vitest';
import type { PaletteGroup } from '../../../../../src/features/application/fe/palette/groups.ts';
import { keepSelection, moveSelection, selectRow, selectTop } from '../../../../../src/features/application/fe/palette/selection.ts';

const group = (key: string, ...rows: string[]): PaletteGroup => ({
  key,
  label: key,
  rows: rows.map((row) => ({ key: row, title: row, choice: { kind: 'surface', surface: row } })),
});

it('begins at the top, and goes from group to group and around', () => {
  const groups = [group('a', 'a1', 'a2'), group('b', 'b1')];
  const seen = [selectTop(groups)];
  for (const by of [1, 1, 1, -1] as const) seen.push(moveSelection(groups, seen.at(-1)!, by));
  expect(seen.map(({ row }) => row)).toEqual(['a1', 'a2', 'b1', 'a1', 'b1']);
});

it('stays in the group it began in when another arrives above it', () => {
  const selected = keepSelection([group('b', 'b1', 'b2')], selectTop([]));
  expect(selected.row).toBe('b1');
  expect(keepSelection([group('a', 'a1'), group('b', 'b1', 'b2')], selected).row).toBe('b1');
  // It is still the best of its group that is selected, until the person moves
  expect(keepSelection([group('a', 'a1'), group('b', 'b2', 'b1')], selected).row).toBe('b2');
  expect(keepSelection([group('a', 'a1')], selected).row).toBe('a1');
});

it('stays on the row the person moved to for as long as it is listed', () => {
  const groups = [group('a', 'a1'), group('b', 'b1', 'b2', 'b3')];
  const selected = selectRow(groups, 'b2');
  expect(keepSelection([group('a', 'a1'), group('b', 'b3', 'b1', 'b2')], selected).row).toBe('b2');
  expect(keepSelection([group('b2s', 'b2'), group('b', 'b3')], selected)).toMatchObject({ row: 'b2', group: 'b2s' });
  expect(keepSelection([group('a', 'a1'), group('b', 'b3')], selected).row).toBe('b3');
});

it('selects nothing in an empty list, and moves nowhere', () => {
  expect(selectTop([]).row).toBeUndefined();
  expect(moveSelection([], selectTop([]), -1).row).toBeUndefined();
});
