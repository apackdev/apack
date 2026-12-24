// What the windows read of the pages, and which of them hear of a change.
import { describe, expect, it } from 'vitest';
import { create, query, write } from '#generated/ears.ts';
import { linksIn } from '#features/pages/links.ts';
import type { PageId } from '#features/pages/entities.ts';
import { pagesService } from '#features/pages/service.ts';
import { views } from '#features/pages/views.ts';
import { answered } from '../../_support/asks.ts';
import { startPages } from '../../_support/pages.ts';
import { measureStorage } from '../../storage-work.ts';

const linkTo = (id: PageId, label: string) => `[${label}](apack-ref://page/${id})`;
/** What a view answered last */
const value = async <T>(watched: { next(): Promise<{ ok: boolean; value?: T }> }) => (await watched.next()).value;

describe('typing in a page', () => {
  it('reaches the windows that show it, and neither the tree nor the others', async () => {
    const { run, watch, settle } = await startPages();
    const [first, second] = [create('Document', { content: 'one' }).id(), create('Document', { content: 'two' }).id()];
    const [tree, one, other] = [watch('tree'), watch('byId', { id: first }), watch('byId', { id: second })];
    await Promise.all([tree.next(), one.next(), other.next()]);
    await answered(run.save({ id: second, field: 'content', text: 'two, typed', base: 'two' }));
    expect(await value(other)).toMatchObject({ content: 'two, typed' });
    await answered(run.seen({ id: second }));
    await settle();
    expect([tree.updates.length, one.updates.length, other.updates.length]).toEqual([1, 1, 2]);

    await answered(run.save({ id: second, field: 'title', text: 'Second', base: '' }));
    expect(await value(tree)).toMatchObject([{ title: '' }, { title: 'Second' }]);
    expect(one.updates).toHaveLength(1);
  });

  it('reaches the page a link in it leads to', async () => {
    const { run, watch } = await startPages();
    const [from, to] = [create('Document', { title: 'From' }).id(), create('Document', { title: 'To' }).id()];
    const backlinks = watch('backlinks', { id: to });
    expect(await value(backlinks)).toEqual([]);
    const text = `See ${linkTo(to, 'there')} and ${linkTo(from, 'here')}`;
    await answered(run.save({ id: from, field: 'content', text, base: '' }));
    expect(await value(backlinks)).toMatchObject([{ id: from, title: 'From' }]);
    expect(views.backlinks({ id: from }), 'a page is no backlink of itself').toEqual([]);
    await answered(run.save({ id: from, field: 'content', text: 'See there', base: text }));
    expect(await value(backlinks)).toEqual([]);
  });
});

describe('a page that is open', () => {
  it('is still there in the trash, which it says, and nothing once it is gone', async () => {
    const { run, watch } = await startPages();
    const id = create('Document', { title: 'Doomed', content: 'text' }).id();
    const open = watch('byId', { id });
    expect(await value(open)).not.toHaveProperty('trashedAt');
    await answered(run.trash({ ids: [id] }));
    expect(await value(open)).toMatchObject({ content: 'text', trashedAt: expect.any(Number) });
    await answered(run.destroy({ ids: [id] }));
    expect(await value(open)).toBeNull();
  });
});

describe('the pages opened last', () => {
  it('come latest first, as many as are asked for', async () => {
    const { run } = await startPages();
    const [oldest] = [3, 9, 7, undefined].map((seenAt) =>
      create('Document', { title: String(seenAt), seenAt, createdAt: 5, updatedAt: 5 }).id(),
    );
    expect(views.recent({ limit: 2 }).map(({ title }) => title)).toEqual(['9', '7']);
    await answered(run.seen({ id: oldest }));
    expect(views.recent({ limit: 9 }).map(({ title }) => title)).toEqual(['3', '9', '7']);
    expect(query.ids(oldest).pickOne()?.updatedAt, 'to open a page is no edit').toBe(5);
  });
});

describe('what a text can refer to', () => {
  it('is every page that is not in the trash: those open last first, then by their titles', async () => {
    const { run } = await startPages();
    const [gone] = ['Gone', 'Shopping', 'Plans'].map((title) => create('Document', { title }).id());
    create('Document', { title: 'Taxes', seenAt: 3 });
    create('Document', { title: 'Diary', seenAt: 9 });
    await answered(run.trash({ ids: [gone] }));
    expect(views.references().map(({ title }) => title)).toEqual(['Diary', 'Taxes', 'Plans', 'Shopping']);
  });
});

describe('a search', () => {
  const titles = (text: string, tag?: string) => views.search({ text, tag }).map(({ title }) => title);

  it('finds words in titles, texts and tags as they are typed, and says where', async () => {
    await startPages();
    create('Document', { title: 'Garden plans', content: '# Spring\n\nPlant the **tomatoes** early' });
    create('Document', { title: 'Shopping', content: 'milk\n- [ ] tomatoes and basil', tags: ['errands'] });
    create('Document', { title: 'Taxes', content: 'due in April' });
    expect(titles('gard')).toEqual(['Garden plans']);
    expect(titles('tomat').toSorted()).toEqual(['Garden plans', 'Shopping']);
    expect(titles('errands')).toEqual(['Shopping']);
    const [{ title, titleMarks }] = views.search({ text: 'garden' });
    expect(titleMarks.map(([from, to]) => title.slice(from, to))).toEqual(['Garden']);
    const found = views.search({ text: 'tomatoes basil' });
    expect(found.map(({ text }) => text)).toEqual(['tomatoes and basil']);
    expect(found[0].textMarks.map(([from, to]) => found[0].text.slice(from, to))).toEqual(['tomatoes', 'basil']);
  });

  it('doesn’t find the address of a link', async () => {
    await startPages();
    const to = create('Document', { title: 'Plans' }).id();
    create('Document', { title: 'Home', content: `${linkTo(to, 'my plans')} and [the web](https://example.com/page)` });
    expect(titles('page')).toEqual([]);
    expect(titles('plans').toSorted()).toEqual(['Home', 'Plans']);
  });

  it('lists the pages of a tag, and finds among them', async () => {
    await startPages();
    create('Document', { title: 'b', content: 'first line\nsecond', tags: ['x'] });
    create('Document', { title: 'a', tags: ['x', 'y'] });
    create('Document', { title: 'b too', content: 'second' });
    expect(views.search({ text: '', tag: 'x' })).toMatchObject([{ title: 'a' }, { title: 'b', text: 'first line' }]);
    expect(titles('second', 'x')).toEqual(['b']);
    expect(titles('')).toEqual([]);
  });

  it('answers whatever is typed', async () => {
    await startPages();
    create('Document', { title: 'What is it?', content: 'a "quote", and more: 50% (or less)' });
    for (const text of ['"', '"quo', 'a OR', 'OR', '-', '-a', 'more:', 'nofield:x', '(', '50%', '*', '\\', 'a AND (', '?', '~2', '^']) {
      expect(() => views.search({ text }), text).not.toThrow();
    }
  });

  it('finds none in the trash', async () => {
    const { run } = await startPages();
    const id = create('Document', { title: 'Doomed' }).id();
    await answered(run.trash({ ids: [id] }));
    expect(titles('doomed')).toEqual([]);
  });
});

describe('the slash commands', () => {
  it('are the pages of that type, by the word they are typed by, with what they say and refer to', async () => {
    await startPages();
    const style = create('Document', { title: 'Style' }).id();
    const content = `Sum up … in this ${linkTo(style, 'style')}`;
    create('Document', { title: '/Sum it up', description: 'In a few lines', content, type: 'command' });
    create('Document', { title: 'greet', type: 'command' });
    create('Document', { title: ' / ', type: 'command' });
    create('Document', { title: 'no command' });
    expect(views.commands()).toEqual([
      { id: expect.any(String), name: 'greet', content: '', references: [] },
      {
        id: expect.any(String),
        name: 'Sum-it-up',
        description: 'In a few lines',
        content,
        references: [{ type: 'page', id: style, label: 'style' }],
      },
    ]);
  });
});

describe('the tags', () => {
  it('are those that pages have, each with how many', async () => {
    const { run } = await startPages();
    for (const tags of [['b', 'a'], ['a'], []]) create('Document', { tags });
    await answered(run.trash({ ids: [create('Document', { tags: ['a', 'gone'] }).id()] }));
    expect(views.tags()).toEqual([
      { name: 'a', count: 2 },
      { name: 'b', count: 1 },
    ]);
  });
});

describe('what the pages cost to read', () => {
  it('is as many reads of the database however many there are', async () => {
    await startPages();
    const top = pagesService.add({ title: 'Page of all' });
    const reads = [10, 60].map((count) => {
      while (query('Document').count() < count) pagesService.add({ title: 'Page', content: 'text' }, { target: top });
      return [() => views.tree(), () => views.search({ text: 'page' })].map((read: () => unknown) => measureStorage(read).work.readCalls);
    });
    expect(reads[1]).toEqual(reads[0]);
  });
});

describe('the links of a page', () => {
  it('are those its text makes, after any row of writes', async () => {
    let state = 3;
    const next = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
    await startPages();
    const ids = Array.from({ length: 6 }, (_, index) => `Document-${index}` as PageId);
    for (let step = 0; step < 150; step++) {
      const id = ids[next(ids.length)];
      const content = Array.from({ length: next(4) }, () => (next(3) ? linkTo(ids[next(ids.length)], 'x') : '`apack-ref://page/x`')).join(
        ' ',
      );
      const what = next(6);
      if (!query.withTrashed.ids(id).exists()) create('Document', { id, content });
      else if (what === 0) write(id).destroy();
      else if (what === 1) write(id).trash();
      else write(id).set('content', content);
      for (const page of query.withTrashed('Document').pickAll()) {
        expect(page.links).toEqual(linksIn(page.content).filter((link) => link !== page.id));
      }
    }
    expect(query.withTrashed('Document').count()).toBeGreaterThan(2);
  });
});
