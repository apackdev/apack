// The rows the trees are drawn from, and what putting some of them somewhere asks for.
import { describe, expect, it } from 'vitest';
import type { DiskEntry } from '#features/pages/disk.ts';
import type { PageId } from '#features/pages/entities.ts';
import { moveOf, newPlaceOf, nodesOf, openFolders, type Listing, type Node } from '#features/pages/fe/nodes.ts';
import { shownUnder, treeOf, type PageEntry } from '#features/pages/tree.ts';

const page = (title: string, more: Partial<PageEntry> = {}): PageEntry => ({
  id: `Document-${title}` as PageId,
  title,
  favorite: false,
  hideCompleted: false,
  ...more,
});
const entry = (file: string, kind: DiskEntry['kind'] = 'markdown'): DiskEntry => ({
  file,
  name: file.split('/').at(-1)!,
  kind,
  path: `/disk/${file}`,
});

/** Home(Plan Done) and the folder Disk, in which `sub` is open too */
const tree = treeOf([
  page('Home'),
  page('Done', { parent: 'Document-Home', completed: true }),
  page('Plan', { parent: 'Document-Home' }),
  page('Disk', { path: '/disk' }),
  page('Shed', { path: '/shed' }),
]);
const LISTED: Record<string, Listing> = {
  '': { entries: [entry('sub', 'folder'), entry('far', 'folder'), entry('a.md')] },
  'sub': { entries: [entry('sub/b.md')] },
};
const rows = nodesOf(
  shownUnder(tree),
  (parent) => shownUnder(tree, parent),
  ({ id, file }) => (id === 'Document-Disk' ? LISTED[file] : undefined),
);

/** `Home(Plan Done~) Disk(…)`: `~` after one that is done, `(?)` after a folder that wasn't read */
const drawn = (nodes: readonly Node[]): string =>
  nodes
    .map(({ name, isFaint, children, isBranch, problem }) => {
      const below = children ? `(${drawn(children)})` : isBranch ? `(${problem ?? '?'})` : '';
      return `${name}${isFaint ? '~' : ''}${below}`;
    })
    .join(' ');

function row(name: string, among: readonly Node[] = rows): Node {
  const all = (nodes: readonly Node[]): Node[] => nodes.flatMap((node) => [node, ...all(node.children ?? [])]);
  return all(among).find((node) => node.name === name)!;
}

describe('the rows', () => {
  it('are the pages, those that are done last, and what was read of the folders on disk', () => {
    expect(drawn(rows)).toBe('Home(Plan Done~) Disk(sub(b.md) far(?) a.md) Shed(?)');
    expect([row('Plan').id, row('Disk').id, row('b.md').id]).toEqual(['Document-Plan', 'Document-Disk', 'Document-Disk/sub/b.md']);
  });

  it('say why a folder can’t be read', () => {
    const [broken] = nodesOf(
      [tree.page('Document-Disk')!],
      () => [],
      () => ({ problem: 'It is gone' }),
    );
    expect(drawn([broken])).toBe('Disk(It is gone)');
  });
});

describe('the folders that are open', () => {
  const open = (...names: string[]) => openFolders(tree, new Set(names)).map(({ id, file }) => `${id}/${file}`);

  it('are those that are seen open', () => {
    expect(open('Document-Disk', 'Document-Disk/sub', 'Document-Home')).toEqual(['Document-Disk/', 'Document-Disk/sub']);
    expect(open('Document-Disk', 'Document-Disk/sub/deeper'), 'one in a closed one').toEqual(['Document-Disk/']);
    expect(open('Document-Disk/sub'), 'one in the closed folder itself').toEqual([]);
    expect(open('Document-gone', 'Document-gone/sub')).toEqual([]);
  });
});

describe('putting rows somewhere', () => {
  const put = (names: string[], position: 'before' | 'after' | 'inside', target?: string) =>
    moveOf(
      tree,
      names.map((name) => row(name)),
      { target: target === undefined ? undefined : row(target), position },
    );

  it('moves pages among pages', () => {
    expect(put(['Plan'], 'before', 'Home')).toEqual({
      pages: ['Document-Plan'],
      place: { target: 'Document-Home', position: 'before' },
    });
    expect(put(['Plan', 'Done'], 'inside')).toEqual({ pages: ['Document-Plan', 'Document-Done'], place: { position: 'inside' } });
    expect(put(['Disk'], 'inside', 'Home'), 'a folder on disk is a page among them').toMatchObject({ pages: ['Document-Disk'] });
    expect(put(['Home'], 'inside', 'Plan'), 'into itself').toBeUndefined();
  });

  it('moves files into a folder, which holds them by name', () => {
    const intoSub = { files: [{ id: 'Document-Disk', file: 'a.md' }], into: { id: 'Document-Disk', file: 'sub' } };
    expect(put(['a.md'], 'inside', 'sub')).toEqual(intoSub);
    expect(put(['a.md'], 'after', 'b.md'), 'beside one is in its folder').toEqual(intoSub);
    expect(put(['b.md'], 'before', 'a.md')).toMatchObject({ into: { id: 'Document-Disk', file: '' } });
    expect(put(['b.md'], 'inside', 'Shed'), 'into another folder').toMatchObject({ into: { id: 'Document-Shed', file: '' } });
    expect(put(['a.md'], 'inside', 'Disk'), 'where they are').toBeUndefined();
    expect(put(['b.md'], 'inside', 'a.md'), 'into a file').toBeUndefined();
  });

  it('never puts files among pages, nor pages among files, nor both at once', () => {
    expect(put(['a.md'], 'inside', 'Home')).toBeUndefined();
    expect(put(['a.md'], 'before', 'Disk')).toBeUndefined();
    expect(put(['a.md'], 'inside')).toBeUndefined();
    expect(put(['Plan'], 'inside', 'Disk')).toBeUndefined();
    expect(put(['Plan'], 'after', 'a.md')).toBeUndefined();
    expect(put(['Plan', 'a.md'], 'inside', 'sub')).toBeUndefined();
  });

  it('makes a page of what comes from elsewhere wherever a page can be', () => {
    const at = (position: 'before' | 'after' | 'inside', target?: string) =>
      newPlaceOf(tree, { target: target === undefined ? undefined : row(target), position });
    expect(at('before', 'Plan')).toEqual({ target: 'Document-Plan', position: 'before' });
    expect(at('inside', 'Home')).toEqual({ target: 'Document-Home', position: 'inside' });
    expect(at('after', 'Disk'), 'beside a folder on disk').toEqual({ target: 'Document-Disk', position: 'after' });
    expect(at('inside')).toEqual({ position: 'inside' });
    expect([at('inside', 'Disk'), at('before', 'a.md'), at('inside', 'sub')], 'among its files').toEqual([undefined, undefined, undefined]);
  });
});
