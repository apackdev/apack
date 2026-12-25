// What becomes of the pages a pack ships as it ships others and the user makes them theirs.
import { describe, expect, it } from 'vitest';
import type { PageId } from '#features/pages/entities.ts';
import type { FiledPage } from '#features/pages/codec.ts';
import { hashOf, shippedChanges, type ShippedText } from '#features/pages/shipped.ts';

const idOf = (name: string) => `Document-${name}` as PageId;
const text = (content: string): FiledPage => ({ title: 'Page', content, tags: [], favorite: false, hideCompleted: false });

/** A user's pages, and a pack that ships what it is told to, one release after another */
function installed() {
  const pages = new Map<PageId, ShippedText>();
  let written: ReadonlyMap<PageId, string> = new Map();
  return {
    pages,
    /** Ships pages by name and content, and answers what was done to which */
    ship(contents: Record<string, string>) {
      const shipped = Object.entries(contents).map(([name, content]) => ({
        id: idOf(name),
        path: `${name}.md`,
        page: text(content),
        says: [],
      }));
      const changes = shippedChanges(shipped, written, pages);
      for (const { id, page } of [...changes.create, ...changes.update]) pages.set(id, page);
      for (const id of changes.remove) pages.delete(id);
      written = changes.written;
      const names = (ids: readonly PageId[]) => ids.map((id) => id.replace('Document-', ''));
      return {
        create: names(changes.create.map(({ id }) => id)),
        update: names(changes.update.map(({ id }) => id)),
        remove: names(changes.remove),
      };
    },
    contents: () => Object.fromEntries([...pages].map(([id, { content }]) => [id.replace('Document-', ''), content])),
    edit: (name: string, content: string) => pages.set(idOf(name), { ...pages.get(idOf(name))!, content }),
    remove: (name: string) => pages.delete(idOf(name)),
  };
}

const nothing = { create: [], update: [], remove: [] };

describe('a page a pack ships', () => {
  it('is written once, and again when the pack changes it', () => {
    const app = installed();
    expect(app.ship({ a: '1', b: '1' })).toEqual({ ...nothing, create: ['a', 'b'] });
    expect(app.ship({ a: '1', b: '1' })).toEqual(nothing);
    expect(app.ship({ a: '2', b: '1', c: '1' })).toEqual({ ...nothing, create: ['c'], update: ['a'] });
    expect(app.contents()).toEqual({ a: '2', b: '1', c: '1' });
  });

  it("is the user's once they changed it, whatever the pack ships then", () => {
    const app = installed();
    app.ship({ a: '1' });
    app.edit('a', 'mine');
    expect([app.ship({ a: '2' }), app.ship({ a: '3' }), app.ship({ a: '1' })]).toEqual([nothing, nothing, nothing]);
    expect(app.contents()).toEqual({ a: 'mine' });

    app.edit('a', '1');
    expect(app.ship({ a: '4' }), 'and follows again when they put it back').toEqual({ ...nothing, update: ['a'] });
  });

  it('stays deleted, whatever the pack ships then', () => {
    const app = installed();
    app.ship({ a: '1', b: '1' });
    app.remove('a');
    expect([app.ship({ a: '1', b: '1' }), app.ship({ a: '2', b: '1' })]).toEqual([nothing, nothing]);
    expect(app.contents()).toEqual({ b: '1' });
  });

  it('goes when the pack ships it no more, unless the user changed it', () => {
    const app = installed();
    app.ship({ a: '1', b: '1', c: '1' });
    app.edit('b', 'mine');
    app.remove('c');
    expect(app.ship({})).toEqual({ ...nothing, remove: ['a'] });
    expect(app.contents()).toEqual({ b: 'mine' });
    expect(app.ship({ a: '1', b: '1', c: '1' }), 'and is new when it is shipped again, where nothing stands').toEqual({
      ...nothing,
      create: ['a', 'c'],
    });
    expect(app.contents()).toEqual({ a: '1', b: 'mine', c: '1' });
  });
});

it('tells pages apart by all that a pack says of them, and by nothing that is the user’s', () => {
  const page = text('one');
  const others: Partial<FiledPage>[] = [
    { title: 'Other' },
    { content: 'two' },
    { type: 'command' },
    { icon: '👋' },
    { description: 'What it does' },
    { tags: ['one'] },
    { icon: 'What it does' },
  ];
  expect(new Set([page, ...others.map((other) => ({ ...page, ...other }))].map(hashOf)).size).toBe(others.length + 1);
  expect(hashOf({ ...page, favorite: true, completed: true, order: 3 } as FiledPage)).toBe(hashOf(page));
});
