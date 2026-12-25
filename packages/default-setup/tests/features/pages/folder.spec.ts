// A tree of pages to a folder of files and back.
import { describe, expect, it } from 'vitest';
import type { PageId } from '#features/pages/entities.ts';
import { writePageFile, type FiledPage } from '#features/pages/codec.ts';
import { filesFor, pageAt, pagesIn, type PageBranch } from '#features/pages/folder.ts';

const pageOf = (title: string, more: Partial<FiledPage> = {}): FiledPage => ({
  title,
  content: `About ${title}`,
  tags: [],
  favorite: false,
  hideCompleted: false,
  ...more,
});
const branch = (title: string, under: PageBranch[] = [], more?: Partial<FiledPage>): PageBranch => ({ page: pageOf(title, more), under });
const written = (branches: PageBranch[]) => filesFor(branches).map(({ path, page }) => ({ path, text: writePageFile(page) }));

describe('the files of a tree', () => {
  it('are named after their pages, a page with others under it as the index of its folder', () => {
    expect(
      filesFor([branch('Plans', [branch('Now'), branch('Later', [branch('Far')])]), branch('Ideas')]).map(({ path, page }) => [
        path,
        page.order,
      ]),
    ).toEqual([
      ['Plans/index.md', 1],
      ['Plans/Now.md', 1],
      ['Plans/Later/index.md', 2],
      ['Plans/Later/Far.md', 1],
      ['Ideas.md', 2],
    ]);
  });

  it('never have the same name on any disk, nor that of the index or the pictures', () => {
    const titles = ['Plans', 'plans', 'PLANS ', 'Plans 2', 'index', 'Media', '', '?'];
    const paths = filesFor([...titles.map((title) => branch(title)), branch('plans', [branch('One')])]).map(({ path }) => path);
    expect(paths).toEqual([
      'Plans.md',
      'plans 2.md',
      'PLANS 3.md',
      'Plans 2 2.md',
      'index 2.md',
      'Media 2.md',
      'Untitled.md',
      'Untitled 2.md',
      'plans 4/index.md',
      'plans 4/One.md',
    ]);
  });
});

describe('the pages of a folder', () => {
  it('are the tree that was written', () => {
    let count = 0;
    /** A tree with titles that repeat, as deep as it is told */
    const grow = (depth: number): PageBranch[] =>
      Array.from({ length: 3 }, () => {
        const id = `Document-${count++}` as PageId;
        return branch(['Plans', 'index', 'plans', 'a/b'][count % 4], depth > 0 && count % 2 === 0 ? grow(depth - 1) : [], {
          id,
          tags: [id],
        });
      });
    const tree = grow(4);
    const flat = (branches: readonly PageBranch[], parent?: PageId): unknown[] =>
      branches.flatMap(({ page, under }, index) => [{ page: { ...page, order: index + 1 }, parent }, ...flat(under, page.id)]);

    const { pages, problems } = pagesIn(written(tree).toReversed(), 'here');
    expect(pages.map(({ page, parent }) => ({ page, parent }))).toEqual(flat(tree));
    expect(pages.length).toBeGreaterThan(10);
    expect(problems).toEqual([]);
  });

  it('from another app are its files and folders, by name', () => {
    const { pages, problems } = pagesIn(
      [
        { path: 'note 10.md', text: 'ten' },
        { path: 'Trips/Rome.txt', text: 'colosseum' },
        { path: 'note 2.md', text: '---\ntitle: [broken\n---\ntwo' },
        { path: 'Trips/2026/Oslo.markdown', text: '---\ntitle: Oslo in March\n---\nfjord' },
        { path: 'first.md', text: '---\norder: 1\n---\n' },
      ],
      '/notes',
    );
    const at = (path: string) => pageAt('/notes', path);
    expect(pages.map(({ id, parent, path, page: { title, content } }) => [path, title, content, parent, id])).toEqual([
      ['first.md', 'first', '', undefined, at('first.md')],
      ['note 2.md', 'note 2', '---\ntitle: [broken\n---\ntwo', undefined, at('note 2.md')],
      ['note 10.md', 'note 10', 'ten', undefined, at('note 10.md')],
      ['Trips/index.md', 'Trips', '', undefined, at('Trips/index.md')],
      ['Trips/2026/index.md', '2026', '', at('Trips/index.md'), at('Trips/2026/index.md')],
      ['Trips/2026/Oslo.markdown', 'Oslo in March', 'fjord', at('Trips/2026/index.md'), at('Trips/2026/Oslo.markdown')],
      ['Trips/Rome.txt', 'Rome', 'colosseum', at('Trips/index.md'), at('Trips/Rome.txt')],
    ]);
    expect(new Set(pages.map(({ id }) => id)).size).toBe(7);
    expect(problems).toEqual([expect.stringContaining('note 2.md: ')]);
  });

  it('are under the one beside their folder that has its name, unless the folder has an index', () => {
    const files = ['Plans.md', 'Plans/Now.md', 'Plans/Later.md', 'Plans/Later/Far.md', 'Ideas.md', 'Ideas/index.md', 'Ideas/One.md'];
    const { pages } = pagesIn(
      files.map((path) => ({ path, text: path })),
      '/notes',
    );
    const pathOf = new Map(pages.map(({ id, path }) => [id, path]));
    expect(pages.map(({ page, parent }) => [page.content, parent && pathOf.get(parent)])).toEqual([
      ['Ideas/index.md', undefined],
      ['Ideas/One.md', 'Ideas/index.md'],
      ['Ideas.md', undefined],
      ['Plans.md', undefined],
      ['Plans/Later.md', 'Plans.md'],
      ['Plans/Later/Far.md', 'Plans/Later.md'],
      ['Plans/Now.md', 'Plans.md'],
    ]);
  });

  it('are all under the page of the folder itself, when it has one', () => {
    const files = written([branch('Plans', [branch('Now'), branch('Later')])]).map(({ path, text }) => ({
      path: path.replace('Plans/', ''),
      text,
    }));
    const [plans, ...others] = pagesIn(files, '/notes').pages;
    expect(plans.page.title).toBe('Plans');
    expect(others.map(({ page, parent }) => [page.title, parent])).toEqual([
      ['Now', plans.id],
      ['Later', plans.id],
    ]);
  });

  it('are two when two files say they are the same page', () => {
    const text = writePageFile(pageOf('Plans', { id: 'Document-1' as PageId }));
    const { pages } = pagesIn(
      [
        { path: 'Plans.md', text },
        { path: 'Plans copy.md', text },
      ],
      '/notes',
    );
    expect(pages.map(({ id, page }) => [id, page.id])).toEqual([
      ['Document-1', 'Document-1'],
      [pageAt('/notes', 'Plans copy.md'), pageAt('/notes', 'Plans copy.md')],
    ]);
  });
});
