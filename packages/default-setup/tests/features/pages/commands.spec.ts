// What a person does to pages, asked as a window asks it, and what the pages are then.
import { describe, expect, it } from 'vitest';
import { create, get, link, query, restore, trash } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import type { PageId } from '#features/pages/entities.ts';
import type { PagePlace } from '#features/pages/tree.ts';
import { views } from '#features/pages/views.ts';
import { answered, refused } from '../../_support/asks.ts';
import { drawn, startPages } from '../../_support/pages.ts';

type Pages = Awaited<ReturnType<typeof startPages>>;

/** Makes the pages of a line like `Home(Plans Later) Ideas`, and answers their ids by title */
async function make({ run }: Pages, line: string): Promise<Record<string, PageId>> {
  const ids: Record<string, PageId> = {};
  const above: PageId[] = [];
  let last: PageId | undefined;
  for (const [part] of line.matchAll(/\w+|[()]/g)) {
    if (part === '(') above.push(last!);
    else if (part === ')') above.pop();
    else ids[part] = last = await answered(run.add({ page: { title: part }, ...(above.length > 0 && { target: above.at(-1) }) }));
  }
  return ids;
}

const row = (id: PageId) => get(id);
const linkTo = (id: PageId, label: string) => `[${label}](apack-ref://page/${id})`;

describe('a new page', () => {
  it('comes last where it is made, or beside another', async () => {
    const pages = await startPages();
    const { Home, Later } = await make(pages, 'Home(Plans Later) Ideas');
    expect(drawn()).toBe('Home(Plans Later) Ideas');
    await answered(pages.run.add({ page: { title: 'Now' }, target: Later, position: 'before' }));
    await answered(pages.run.add({ page: { title: 'Above' }, target: Home, position: 'before' }));
    expect(drawn()).toBe('Above Home(Plans Now Later) Ideas');
  });

  it('starts as it was asked for', async () => {
    const { run } = await startPages();
    const page = { title: 'Call', type: 'tasklist', content: 'the bank', completed: false, tags: ['money'], icon: '📞' } as const;
    const id = await answered(run.add({ page: { ...page, tags: [...page.tags] } }));
    expect(row(id)).toMatchObject({ ...page, favorite: false });
    expect(row(await answered(run.add({})))).toMatchObject({ title: '', content: '', tags: [], shortCode: 'DOC-2' });
  });

  it('is refused where only files go, and beside a page that is gone', async () => {
    const pages = await startPages();
    const disk = create('Document', { title: 'Disk', path: '/tmp/disk' });
    const { Gone } = await make(pages, 'Gone');
    await answered(pages.run.trash({ ids: [Gone] }));
    expect((await refused(pages.run.add({ target: disk }))).message).toBe('“Disk” is a folder on disk and can only contain files');
    expect((await refused(pages.run.add({ target: Gone, position: 'after' }))).kind).toBe('invalid');
    expect(query.of('Document').count()).toBe(1);
  });

  it('is made of each file, with what its front matter says', async () => {
    const pages = await startPages();
    const { Home } = await make(pages, 'Home Ideas');
    const files = [
      { name: 'Trip to Rome.md', text: '# Day one\n' },
      { name: 'x.md', text: '---\nid: Document-elsewhere\ntitle: Greet\ntype: command\ntags: [chat]\npath: /etc\n---\n\nSay hello\n' },
    ];
    const [trip, greet] = await answered(pages.run.addPages({ files, target: Home, position: 'after' }));
    expect(drawn()).toBe('Home Trip to Rome Greet Ideas');
    expect(row(trip)).toMatchObject({ content: '# Day one' });
    expect(row(greet)).toMatchObject({ type: 'command', content: 'Say hello', tags: ['chat'] });
    expect(row(greet)).not.toHaveProperty('path');
    expect(greet).not.toBe('Document-elsewhere');
  });
});

describe('a move', () => {
  it('puts pages under one, beside one and at the top, in the order they are given', async () => {
    const pages = await startPages();
    const { Home, Plans, Now, Later, Ideas } = await make(pages, 'Home(Plans(Now) Later) Ideas');
    const move = (ids: PageId[], place: PagePlace) => answered(pages.run.move({ ids, ...place }));
    await move([Later], { target: Plans, position: 'inside' });
    expect(drawn()).toBe('Home(Plans(Now Later)) Ideas');
    await move([Later, Now], { target: Home, position: 'before' });
    expect(drawn()).toBe('Later Now Home(Plans) Ideas');
    await move([Later], { target: Ideas, position: 'after' });
    expect(drawn()).toBe('Now Home(Plans) Ideas Later');
    await move([Now], { position: 'inside' });
    expect(drawn()).toBe('Home(Plans) Ideas Later Now');
  });

  it('takes along what is under a page, also when that is among those moved', async () => {
    const pages = await startPages();
    const { Plans, Now, Ideas } = await make(pages, 'Home(Plans(Now) Later) Ideas');
    await answered(pages.run.move({ ids: [Now, Plans], target: Ideas, position: 'inside' }));
    expect(drawn()).toBe('Home(Later) Ideas(Plans(Now))');
  });

  it('is refused whole when a page would be in itself, or one of them is gone', async () => {
    const pages = await startPages();
    const { Home, Plans, Now, Ideas, Gone } = await make(pages, 'Home(Plans(Now)) Ideas Gone');
    await answered(pages.run.trash({ ids: [Gone] }));
    const messages = await Promise.all([
      refused(pages.run.move({ ids: [Ideas, Home], target: Now, position: 'inside' })),
      refused(pages.run.move({ ids: [Ideas, Gone], target: Plans, position: 'inside' })),
    ]);
    expect(messages.map(({ message }) => message)).toEqual(["A page can't be moved into itself", 'This page was deleted']);
    expect(drawn()).toBe('Home(Plans(Now)) Ideas');
  });

  it('is no edit of any page', async () => {
    const pages = await startPages();
    const { Home, Plans, Ideas } = await make(pages, 'Home(Plans) Ideas');
    const before = [Home, Plans, Ideas].map((id) => row(id)?.updatedAt);
    await answered(pages.run.move({ ids: [Ideas], target: Plans, position: 'before' }));
    expect([Home, Plans, Ideas].map((id) => row(id)?.updatedAt)).toEqual(before);
  });

  it('works beside a page that something else made without a place', async () => {
    const pages = await startPages();
    const { Home } = await make(pages, 'Home');
    const [first, second] = [create('Document', { title: 'First' }), create('Document', { title: 'Second' })];
    expect(drawn()).toBe('Home First Second');
    await answered(pages.run.move({ ids: [Home], target: first, position: 'after' }));
    expect(drawn()).toBe('First Home Second');
    await answered(pages.run.move({ ids: [second], target: first, position: 'inside' }));
    expect(drawn()).toBe('First(Second) Home');

    // Also one whose parent something else trashed without it
    trash(first);
    expect(drawn()).toBe('Home Second');
    await answered(pages.run.move({ ids: [Home], target: second, position: 'after' }));
    restore(first);
    expect(drawn()).toBe('First Second Home');
  });
});

describe('what is typed', () => {
  it('is stored, with what another window typed elsewhere', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { content: 'one\n\ntwo' } }));
    const save = (text: string, base: string) => run.save({ id, field: 'content', text, base });
    expect(await answered(save('ONE\n\ntwo', 'one\n\ntwo'))).toEqual({ text: 'ONE\n\ntwo' });
    expect(await answered(save('one\n\nTWO', 'one\n\ntwo'))).toEqual({ text: 'ONE\n\nTWO' });
    expect(row(id)?.content).toBe('ONE\n\nTWO');
  });

  it('is refused over the same lines, and says what is there', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { title: 'Plan' } }));
    await answered(run.save({ id, field: 'title', text: 'Plan A', base: 'Plan' }));
    expect(await refused(run.save({ id, field: 'title', text: 'Plan B', base: 'Plan' }))).toMatchObject({
      kind: 'changed',
      text: 'Plan A',
    });
    expect(row(id)?.title).toBe('Plan A');
  });

  it('may be what a command does, which is said no more once it is emptied', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { title: 'review', type: 'command' } }));
    await answered(run.save({ id, field: 'description', text: 'Reads a change', base: '' }));
    expect(row(id)?.description).toBe('Reads a change');
    expect(await answered(run.save({ id, field: 'description', text: '', base: 'Reads a change' }))).toEqual({ text: '' });
    expect(row(id)).not.toHaveProperty('description');
  });

  it('is no edit when it is what is there', async () => {
    const { run } = await startPages();
    const id = create('Document', { content: 'one', createdAt: 5, updatedAt: 5 });
    await answered(run.save({ id, field: 'content', text: 'one', base: 'one' }));
    await answered(run.save({ id, field: 'content', text: 'one', base: 'something older' }));
    expect(row(id)?.updatedAt).toBe(5);
    await answered(run.save({ id, field: 'content', text: 'one two', base: 'one' }));
    expect(row(id)?.updatedAt).toBeGreaterThan(5);
  });

  it('is kept for a page that went to the trash meanwhile, and refused for one that is gone', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { content: 'one' } }));
    await answered(run.trash({ ids: [id] }));
    await answered(run.save({ id, field: 'content', text: 'one two', base: 'one' }));
    expect(views.byId({ id })).toMatchObject({ content: 'one two', trashedAt: expect.any(Number) });
    await answered(run.destroy({ ids: [id] }));
    expect((await refused(run.save({ id, field: 'content', text: 'x', base: 'one two' }))).kind).toBe('not-found');
  });
});

describe('a change', () => {
  it('sets what it says and clears what it says is null', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { title: 'Call', completed: false, icon: '📞' } }));
    await answered(run.change({ id, changes: { completed: true, favorite: true, tags: ['a'], type: 'command', icon: null } }));
    expect(row(id)).toMatchObject({ title: 'Call', completed: true, favorite: true, tags: ['a'], type: 'command' });
    expect(row(id)).not.toHaveProperty('icon');
    await answered(run.change({ id, changes: { completed: null, type: null } }));
    expect(row(id)).not.toHaveProperty('completed');
    expect((await refused(run.change({ id: 'Document-none' as PageId, changes: {} }))).kind).toBe('not-found');
  });
});

describe('the trash', () => {
  it('takes a page with all that is under it, and gives it back where it was', async () => {
    const pages = await startPages();
    const { Plans, Now } = await make(pages, 'Home(First Plans(Now(Deep)) Last)');
    await answered(pages.run.trash({ ids: [Plans, Now] }));
    expect(drawn()).toBe('Home(First Last)');
    expect(views.trash()).toMatchObject([{ title: 'Plans', under: 2 }]);
    await answered(pages.run.restore({ ids: [Plans] }));
    expect(drawn()).toBe('Home(First Plans(Now(Deep)) Last)');
    expect(views.trash()).toEqual([]);
  });

  it('gives a page back among the others that were moved there meanwhile', async () => {
    const pages = await startPages();
    const { First, Second, Other } = await make(pages, 'First Second Third Other');
    await answered(pages.run.trash({ ids: [Second] }));
    await answered(pages.run.move({ ids: [Other], target: First, position: 'after' }));
    await answered(pages.run.restore({ ids: [Second] }));
    expect(drawn()).toBe('First Other Second Third');
  });

  it('leaves in it what went there before', async () => {
    const pages = await startPages();
    const { Plans, Now } = await make(pages, 'Home(Plans(Now(Deep) Later))');
    await answered(pages.run.trash({ ids: [Now] }));
    await answered(pages.run.trash({ ids: [Plans] }));
    expect(views.trash().map(({ title, under }) => [title, under])).toEqual([
      ['Plans', 1],
      ['Now', 1],
    ]);
    await answered(pages.run.restore({ ids: [Plans] }));
    expect(drawn()).toBe('Home(Plans(Later))');
  });

  it('gives back all that went there with a page, also from under one that something else gave back before', async () => {
    const pages = await startPages();
    const { Plans, Now } = await make(pages, 'Plans(Now(Deep))');
    await answered(pages.run.trash({ ids: [Plans] }));
    restore(Now);
    await answered(pages.run.restore({ ids: [Plans] }));
    expect(drawn()).toBe('Plans(Now(Deep))');
  });

  it('gives a page back at the top when what it was under is not there', async () => {
    const pages = await startPages();
    const { Plans, Now, Later } = await make(pages, 'Home(Plans(Now Later)) Ideas');
    await answered(pages.run.trash({ ids: [Plans] }));
    await answered(pages.run.restore({ ids: [Later] }));
    expect(drawn()).toBe('Home Ideas Later');
    await answered(pages.run.restore({ ids: [Now, Plans] }));
    expect(drawn()).toBe('Home(Plans(Now)) Ideas Later');
  });

  it('is emptied of a page for good, whose links become plain words', async () => {
    const pages = await startPages();
    const { Plans, Now, Ideas, Old } = await make(pages, 'Plans(Now Old) Ideas');
    const text = `See ${linkTo(Now, 'now')} and ${linkTo(Ideas, 'ideas')}`;
    await answered(pages.run.save({ id: Ideas, field: 'content', text, base: '' }));
    await answered(pages.run.trash({ ids: [Old] }));
    await answered(pages.run.trash({ ids: [Plans] }));
    expect(row(Ideas)?.content, 'as long as it can come back').toBe(text);
    const before = row(Ideas)?.updatedAt;

    await answered(pages.run.destroy({ ids: [Plans] }));
    expect([Plans, Now].map(row)).toEqual([null, null]);
    expect(row(Ideas)).toMatchObject({ content: `See now and ${linkTo(Ideas, 'ideas')}`, updatedAt: before });
    expect((await refused(pages.run.restore({ ids: [Plans] }))).kind).toBe('not-found');
    await answered(pages.run.restore({ ids: [Old] }));
    expect(drawn()).toBe('Ideas Old');
  });

  it('is emptied of everything at once, and of nothing that is not in it', async () => {
    const pages = await startPages();
    const { Home, Plans } = await make(pages, 'Home Plans Ideas');
    await answered(pages.run.trash({ ids: [Home, Plans] }));
    await answered(pages.run.destroy({ ids: Object.values(await make(pages, 'More')) }));
    await answered(pages.run.emptyTrash());
    expect([views.trash(), drawn()]).toEqual([[], 'Ideas More']);
  });
});

it('the trash keeps pages for a week, and is cleared of older ones when the app starts', async () => {
  const day = 24 * 60 * 60 * 1000;
  const [old, under, young] = ['Old', 'Under', 'Young'].map((title) => create('Document', { title }));
  link(old, 'has_page', under, { weight: 1 });
  create('Document', { title: 'Home', content: `${linkTo(old, 'old')} ${linkTo(young, 'young')}` });
  trash(old, Date.now() - 8 * day);
  for (const id of [under, young]) trash(id, Date.now() - 6 * day);

  const { run } = await startPages();
  expect(
    views
      .trash()
      .map(({ title }) => title)
      .toSorted(),
  ).toEqual(['Under', 'Young']);
  expect(query.of('Document').first(['content'])?.content).toBe(`old ${linkTo(young, 'young')}`);
  await answered(run.restore({ ids: [under] }));
  expect(drawn()).toBe('Home Under');
});

describe('a tag', () => {
  const colours = () =>
    Object.fromEntries(
      settingsOf('pages')
        .get()
        .tags.map(({ name, color }) => [name, color]),
    );

  it('has its new name on every page, and keeps its colour', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { tags: ['x', 'Research'] } }));
    const trashed = await answered(run.add({ page: { tags: ['Research'] } }));
    await answered(run.trash({ ids: [trashed] }));
    const before = colours();
    await answered(run.renameTag({ name: 'Research', to: ' Reading ' }));
    expect([id, trashed].map((each) => row(each)?.tags)).toEqual([['x', 'Reading'], ['Reading']]);
    expect(colours()).toMatchObject({ Reading: before.Research });
    expect(colours()).not.toHaveProperty('Research');
    expect((await refused(run.renameTag({ name: 'Reading', to: ' ' }))).message).toBe('A tag needs a name');
  });

  it('is one with another when it takes its name, and gone when it is removed', async () => {
    const { run } = await startPages();
    const id = await answered(run.add({ page: { tags: ['Research', 'Reference', 'x'] } }));
    const before = colours();
    await answered(run.renameTag({ name: 'Research', to: 'Reference' }));
    expect(row(id)?.tags).toEqual(['Reference', 'x']);
    expect(colours().Reference).toBe(before.Reference);
    await answered(run.removeTag({ name: 'x' }));
    await answered(run.removeTag({ name: 'Reference' }));
    expect([row(id)?.tags, Object.keys(colours()).length]).toEqual([[], Object.keys(before).length - 2]);
  });

  it('is offered before a page has it, in the colour it was given last', async () => {
    const { run } = await startPages();
    const before = colours();
    await answered(run.keepTag({ name: ' Garden ', color: '#111111' }));
    await answered(run.keepTag({ name: 'Research', color: '#222222' }));
    expect(colours()).toEqual({ ...before, Garden: '#111111', Research: '#222222' });
    await answered(run.keepTag({ name: 'Garden' }));
    expect(colours()).toEqual({ ...before, Garden: undefined, Research: '#222222' });
    expect((await refused(run.keepTag({ name: ' ' }))).kind).toBe('invalid');
  });
});

describe('any row of changes', () => {
  it.each([7, 11, 13])('leaves each page once, where it was put last (%i)', async (seed) => {
    let state = seed;
    const next = (limit: number) => (state = (state * 48271) % 2147483647) % limit;
    const { run } = await startPages();
    // The pages by hand: what is under each, those in the trash too, and what went there together
    const TOP = 'top';
    const under = new Map<string, PageId[]>([[TOP, []]]);
    const trashed = new Map<PageId, number>();
    const parentOf = (id: PageId) => [...under.keys()].find((parent) => under.get(parent)!.includes(id));
    const branch = (id: PageId): PageId[] => [id, ...under.get(id)!.flatMap(branch)];
    const takeOut = (id: PageId) => {
      for (const [parent, ids] of under)
        under.set(
          parent,
          ids.filter((other) => other !== id),
        );
    };
    const put = (id: PageId, target: PageId | undefined, position: PagePlace['position']) => {
      takeOut(id);
      const list = under.get(position === 'inside' ? (target ?? TOP) : parentOf(target!)!)!;
      list.splice(position === 'inside' ? list.length : list.indexOf(target!) + (position === 'after' ? 1 : 0), 0, id);
    };
    const asPut = (id = TOP): string =>
      `(${under
        .get(id)!
        .flatMap((child) => (trashed.has(child) ? [] : child + asPut(child)))
        .join(' ')})`;
    const asShown = (parent?: string): string => {
      const pages = views.tree().filter((page) => page.parent === parent);
      return `(${pages.map(({ id }) => id + asShown(id)).join(' ')})`;
    };

    const done = { added: 0, moved: 0, refused: 0, trashed: 0, restored: 0, destroyed: 0 };
    for (let step = 0; step < 250; step++) {
      const live = [...under.keys()].filter((id): id is PageId => id !== TOP && !trashed.has(id as PageId));
      const some = live.length > 0 ? live[next(live.length)] : undefined;
      const position = (['before', 'after', 'inside'] as const)[next(3)];
      const what = next(10);
      // Few enough that they meet
      if (!some || (what < 3 && live.length < 8)) {
        const id = await answered(run.add(some ? { target: some, position } : {}));
        under.set(id, []);
        put(id, some, some ? position : 'inside');
        done.added++;
      } else if (what < 7) {
        const target = live[next(live.length)];
        const outcome = await run.move({ ids: [some], target, position });
        expect(outcome.ok).toBe(!branch(some).includes(target));
        if (outcome.ok) put(some, target, position);
        done[outcome.ok ? 'moved' : 'refused']++;
      } else if (what < 8) {
        await answered(run.trash({ ids: [some] }));
        for (const id of branch(some)) if (!trashed.has(id)) trashed.set(id, step);
        done.trashed++;
      } else if (trashed.size > 0) {
        const id = [...trashed.keys()][next(trashed.size)];
        const together = branch(id).filter((each) => trashed.get(each) === trashed.get(id));
        for (const each of together) trashed.delete(each);
        if (what < 9) {
          await answered(run.restore({ ids: [id] }));
          const parent = parentOf(id);
          if (parent === undefined || trashed.has(parent as PageId)) put(id, undefined, 'inside');
          done.restored++;
        } else {
          await answered(run.destroy({ ids: [id] }));
          // What was under one of them and went to the trash before stands nowhere now
          for (const each of together) under.delete(each);
          for (const each of together) takeOut(each);
          done.destroyed++;
        }
      }
      expect(asShown(), `after step ${step}`).toBe(asPut());
    }
    expect(Math.min(...Object.values(done)), JSON.stringify(done)).toBeGreaterThan(5);
  });
});
