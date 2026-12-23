// What a tree shows, and where a key moves something in it
import { describe, expect, it } from 'vitest';
import { isWithin, shownRows, stepOf, topmost, type TreeNode } from '../../src/design/internal/tree-rows.ts';

const node = (id: string, children?: TreeNode<null>[], more: Partial<TreeNode<null>> = {}): TreeNode<null> => ({
  id,
  name: id,
  children,
  data: null,
  ...more,
});

const src = node('src', [node('app', [node('main')]), node('index')]);
const nodes = [src, node('docs', []), node('readme')];

describe('the rows shown', () => {
  it('are those whose branches above are all open, each with its level and its place among its siblings', () => {
    const rows = shownRows(nodes, new Set(['src', 'main']));
    expect(
      rows.map(({ node: { id }, parent, level, position, count, isBranch, isOpen }) => [
        id,
        parent?.id,
        level,
        position,
        count,
        isBranch,
        isOpen,
      ]),
    ).toEqual([
      ['src', undefined, 1, 1, 3, true, true],
      ['app', 'src', 2, 1, 2, true, false],
      ['index', 'src', 2, 2, 2, false, false],
      ['docs', undefined, 1, 2, 3, true, false],
      ['readme', undefined, 1, 3, 3, false, false],
    ]);
  });

  it('say why an open branch shows nothing', () => {
    const lazy = [
      node('waiting', undefined, { isBranch: true }),
      node('broken', undefined, { isBranch: true, problem: 'No permission' }),
      node('hollow', []),
      node('full', [node('a')]),
    ];
    const notes = (open: string[]) => Object.fromEntries(shownRows(lazy, new Set(open)).map((row) => [row.node.id, row.note]));
    expect(notes(lazy.map(({ id }) => id))).toEqual({
      waiting: 'loading',
      broken: 'problem',
      hollow: 'empty',
      full: undefined,
      a: undefined,
    });
    expect(Object.values(notes([])).every((note) => note === undefined)).toBe(true);
  });
});

it('takes a branch and what is under it as one thing', () => {
  const rows = shownRows(nodes, new Set(['src', 'app']));
  const ids = (chosen: string[]) => topmost(rows, new Set(chosen)).map(({ id }) => id);
  expect(ids(['src', 'main', 'index', 'readme'])).toEqual(['src', 'readme']);
  expect(ids(['main', 'app'])).toEqual(['app']);
  expect(ids(['main', 'index'])).toEqual(['main', 'index']);
});

it('knows what is under something, however deep', () => {
  const [app, index] = src.children!;
  expect(isWithin(app.children![0], [src])).toBe(true);
  expect(isWithin(src, [src])).toBe(true);
  expect(isWithin(src, [app])).toBe(false);
  expect(isWithin(index, [app])).toBe(false);
});

describe('a step of a key', () => {
  const rows = shownRows(nodes, new Set(['src', 'app']));
  const step = (id: string, key: Parameters<typeof stepOf>[2]) => {
    const place = stepOf(rows, id, key);
    return place && [place.position, place.target?.id];
  };

  it('goes past a sibling, and not out at the ends', () => {
    expect(step('docs', 'ArrowUp')).toEqual(['before', 'src']);
    expect(step('docs', 'ArrowDown')).toEqual(['after', 'readme']);
    expect(step('src', 'ArrowUp')).toBeUndefined();
    expect(step('index', 'ArrowDown')).toBeUndefined();
  });

  it('goes in under the sibling above, and out after what it is under', () => {
    expect(step('index', 'ArrowRight')).toEqual(['inside', 'app']);
    expect(step('app', 'ArrowRight')).toBeUndefined();
    expect(step('main', 'ArrowLeft')).toEqual(['after', 'app']);
    expect(step('readme', 'ArrowLeft')).toBeUndefined();
  });
});
