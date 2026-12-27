// The tree of pages: its order, who stands where, and what may be moved where.
import { describe, expect, it } from 'vitest';
import { TOP, type PageId } from '#features/pages/entities.ts';
import {
  filledIn,
  inTreeOrder,
  moveProblem,
  placed,
  placedAsFiled,
  shownUnder,
  taskListOf,
  titleOf,
  treeOf,
  type PageEntry,
  type Place,
} from '#features/pages/tree.ts';

const idOf = (name: string) => `Document-${name}` as PageId;
const nameOf = (id: string) => id.replace('Document-', '');

/** Pages written as an outline: two spaces in for each page above, a name, and what else it is */
function outline(text: string, extra: Record<string, Partial<PageEntry>> = {}): PageEntry[] {
  const above: string[] = [];
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const depth = line.search(/\S/) / 2;
      const name = line.trim();
      above[depth] = name;
      return {
        id: idOf(name),
        title: name,
        favorite: false,
        hideCompleted: false,
        ...(depth > 0 && { parent: idOf(above[depth - 1]!) }),
        ...extra[name],
      };
    });
}

const names = (pages: readonly { id: string }[]) => pages.map(({ id }) => nameOf(id));

describe('the order of the tree', () => {
  const row = (name: string) => ({ id: idOf(name) });
  const place = (source: string, target: string, weight: number): Place => ({
    sourceId: source === TOP ? TOP : idOf(source),
    targetId: idOf(target),
    weight,
  });

  it('is by place among siblings, each page followed by what is under it', () => {
    const list = inTreeOrder(
      [row('b1'), row('b'), row('a'), row('a2'), row('a1')],
      [place(TOP, 'b', 2), place(TOP, 'a', 1), place('a', 'a2', 2), place('b', 'b1', 1), place('a', 'a1', 1)],
    );
    expect(list.map(({ id, parent }) => [nameOf(id), parent && nameOf(parent)])).toEqual([
      ['a', undefined],
      ['a1', 'a'],
      ['a2', 'a'],
      ['b', undefined],
      ['b1', 'b'],
    ]);
  });

  it('shows a page that stands nowhere at the top, with what is under it, and one whose parent is not there', () => {
    const list = inTreeOrder(
      [row('child'), row('made by a script'), row('first'), row('left behind')],
      [place(TOP, 'first', 1), place('made by a script', 'child', 1), place('in the trash', 'left behind', 1)],
    );
    expect(list.map(({ id, parent }) => [nameOf(id), parent && nameOf(parent)])).toEqual([
      ['first', undefined],
      ['made by a script', undefined],
      ['child', 'made by a script'],
      ['left behind', undefined],
    ]);
  });
});

describe('what is looked up in it', () => {
  const tree = treeOf(
    outline('work\n  plans\n    ship\n      docs\nhome', {
      plans: { type: 'tasklist' },
      ship: { completed: false },
      home: { title: '  ' },
    }),
  );

  it('knows what is under a page and above it', () => {
    expect(names(tree.under())).toEqual(['work', 'home']);
    expect(names(tree.under(idOf('plans')))).toEqual(['ship']);
    expect(names(tree.above(idOf('docs')))).toEqual(['work', 'plans', 'ship']);
    expect(tree.above(idOf('gone'))).toEqual([]);
  });

  it('knows the task list a page is or is in', () => {
    expect(taskListOf(tree, idOf('docs'))?.id).toBe(idOf('plans'));
    expect(taskListOf(tree, idOf('plans'))?.id).toBe(idOf('plans'));
    expect(taskListOf(tree, idOf('work'))).toBeUndefined();
  });

  it('calls a page without a title something', () => {
    expect(titleOf(tree.page(idOf('home'))!)).toBe('Untitled');
  });
});

it('lists completed tasks after the others, or not at all where they are hidden', () => {
  const pages = (hideCompleted: boolean) =>
    outline('list\n  done\n  next\n  note\n  later', {
      list: { type: 'tasklist', hideCompleted },
      done: { completed: true },
      next: { completed: false },
      later: { completed: false },
    });
  const shown = (hideCompleted: boolean) => {
    const tree = treeOf(pages(hideCompleted));
    return names(shownUnder(tree, tree.page(idOf('list'))));
  };
  expect(shown(false)).toEqual(['next', 'note', 'later', 'done']);
  expect(shown(true)).toEqual(['next', 'note', 'later']);
});

it('puts what was typed after a slash command where its page wants it, or else under it', () => {
  expect(filledIn('Say $ARGUMENTS, and $ARGUMENTS again', 'hello $& $1')).toBe('Say hello $& $1, and hello $& $1 again');
  expect(filledIn('Review the change', 'the last one')).toBe('Review the change\n\nthe last one');
  expect(filledIn('Review the change', '')).toBe('Review the change');
  expect(filledIn('Say $ARGUMENTS', ''), 'with nothing typed').toBe('Say');
});

describe('moving pages', () => {
  const tree = treeOf(outline('a\n  b\n    c\nd\ndisk', { disk: { path: '/files' } }));
  const problem = (moved: string[], position: 'before' | 'after' | 'inside', target?: string) =>
    moveProblem(tree, moved.map(idOf), { position, target: target && idOf(target) } as Parameters<typeof moveProblem>[2]);

  it('goes anywhere but into what is moved', () => {
    expect(problem(['c'], 'inside')).toBeUndefined();
    expect(problem(['c'], 'inside', 'a')).toBeUndefined();
    expect(problem(['d'], 'before', 'c')).toBeUndefined();
    expect(problem(['b'], 'after', 'a')).toBeUndefined();
    for (const position of ['before', 'after', 'inside'] as const) {
      expect(problem(['a'], position, 'c')).toContain('into itself');
      expect(problem(['a'], position, 'a')).toContain('into itself');
      expect(problem(['d', 'b'], position, 'c'), 'one of several').toContain('into itself');
    }
  });

  it('stays out of a folder on disk, though a page may stand beside one', () => {
    expect(problem(['d'], 'inside', 'disk')).toContain('“disk” is a folder on disk');
    expect(problem(['d'], 'after', 'disk')).toBeUndefined();
    expect(problem(['disk'], 'inside', 'a'), 'the folder itself is a page like any other').toBeUndefined();
  });

  it('refuses a place beside a page that is gone', () => {
    expect(problem(['a'], 'after', 'gone')).toContain('no longer exists');
  });

  it('puts pages beside one of their new siblings, or at the end', () => {
    const siblings = ['a', 'b', 'c', 'd'];
    expect(placed(siblings, ['x'])).toEqual(['a', 'b', 'c', 'd', 'x']);
    expect(placed(siblings, ['x', 'y'], { id: 'b', position: 'before' })).toEqual(['a', 'x', 'y', 'b', 'c', 'd']);
    expect(placed(siblings, ['x'], { id: 'd', position: 'after' })).toEqual(['a', 'b', 'c', 'd', 'x']);
    expect(placed(siblings, ['a'], { id: 'c', position: 'after' }), 'one that was there').toEqual(['b', 'c', 'a', 'd']);
    expect(placed(siblings, ['d', 'b'], { id: 'a', position: 'before' }), 'in the order given').toEqual(['d', 'b', 'a', 'c']);
    expect(placed(siblings, ['b'])).toEqual(['a', 'c', 'd', 'b']);
  });

  it('puts new siblings after the ones they are after elsewhere, and moves none that are there', () => {
    const from = (siblings: string, filed: string) => placedAsFiled([...siblings], [...filed]).join('');
    expect(from('', 'abc')).toBe('abc');
    expect(from('ab', 'xaybz')).toBe('xaybz');
    expect(from('qb', 'xyb'), 'or before the first that is there').toBe('qxyb');
    expect(from('ba', 'axb'), 'where the order is another here').toBe('bax');
    expect(from('q', 'xy'), 'or at the end').toBe('qxy');
  });
});
