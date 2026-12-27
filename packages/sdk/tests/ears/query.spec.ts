// Queries: what each step narrows to and in which order rows come, whichever of them the database works out and which this
// layer does.
import { beforeAll, describe, expect, it } from 'vitest';
import type { AppEars, Condition, EARS } from '../../src/ears/index.ts';
import { _openTestDatabase } from '../../src/testing/index.ts';

let ears: AppEars;
type Id = EARS.EntityId;
const id = (suffix: string) => `Note-${suffix}` as Id;
const names = (ids: readonly string[]) => ids.map((each) => each.slice(each.indexOf('-') + 1));
const notes = () => ears.query.of('Note');

/** Five notes, one more in the trash, and folders in folders that hold them */
beforeAll(() => {
  ({ ears } = _openTestDatabase({
    entityTypes: ['Note', 'Folder'],
    relationKinds: ['has', 'near'],
    rowRules: {
      Note: {
        fields: {
          title: { type: 'string' },
          size: { type: 'number', optional: true },
          state: { type: 'enum', values: ['open', 'done'], optional: true },
          tags: { type: 'list', of: { type: 'string' }, optional: true },
          marks: { type: 'list', of: { type: 'enum', values: ['x', 'y'] }, optional: true },
          data: { type: 'any', optional: true },
        },
        indexes: ['tags', ['state', 'size']],
        search: { title: 2 },
        substrings: ['title'],
      },
      Folder: { fields: { name: { type: 'string', optional: true } } },
    },
  }));
  const note = (suffix: string, fields: Record<string, unknown>) => ears.create('Note', { id: id(suffix), ...fields });
  note('a', { title: 'Red apple', size: 3, state: 'open', tags: ['fruit', 'red'], marks: ['x'], data: { by: 'me' } });
  note('b', { title: 'green pear', size: 1, state: 'done', tags: ['fruit'], marks: ['y'], data: ['fruit', 2] });
  note('c', { title: 'Apple pie', size: 5, state: 'open', tags: [], data: 'fruit salad' });
  note('d', { title: 'blue boat', size: 2 });
  note('e', { title: 'red boat', state: 'open', tags: ['redder'] });
  note('gone', { title: 'red apple thrown away', size: 4, state: 'open', tags: ['fruit'] });
  for (const suffix of ['top', 'mid', 'low']) ears.create('Folder', { id: `Folder-${suffix}`, name: suffix });
  const [top, mid, low] = ['Folder-top', 'Folder-mid', 'Folder-low'] as [Id, Id, Id];
  ears.link(top, 'has', id('c'));
  ears.link(top, 'has', mid, { info: 'first' });
  ears.link(top, 'has', id('a'));
  ears.link(mid, 'has', low);
  ears.link(mid, 'has', id('a'));
  ears.link(mid, 'has', id('gone'));
  ears.link(low, 'has', id('b'));
  ears.link(id('a'), 'near', id('b'));
  ears.link(id('b'), 'near', id('a'));
  ears.trash(id('gone'));
});

describe('where', () => {
  it.each<[string, string, unknown, string[]]>([
    ['a value', 'state', 'open', ['a', 'c', 'e']],
    ['null, for a row without it', 'size', null, ['e']],
    ['no list at all', 'tags', null, ['d']],
    ['a whole list', 'tags', ['fruit', 'red'], ['a']],
    ['any of several', 'state', { in: ['done', 'open'] }, ['a', 'b', 'c', 'e']],
    ['any of none', 'state', { in: [] }, []],
    ['a range', 'size', { gt: 1, lte: 3 }, ['a', 'd']],
    ['every bound given', 'size', { gt: 1, gte: 1, lt: 5, lte: 3 }, ['a', 'd']],
    ['being without it, or with it', 'size', { isNull: false, isPresent: true }, ['a', 'b', 'c', 'd']],
    ['anything else, rows without it too', 'state', { ne: 'open' }, ['b', 'd']],
    ['being there', 'size', { isPresent: true }, ['a', 'b', 'c', 'd']],
    ['how text starts', 'title', { startsWith: 'Red' }, ['a']],
    ['a part of text', 'title', { contains: 'oat' }, ['d', 'e']],
    ['a pattern', 'title', { regex: '^[A-Z]' }, ['a', 'c']],
    ['a value of a list, and not a part of one', 'tags', { contains: 'red' }, ['a']],
    ['a value of a list of names', 'marks', { contains: 'y' }, ['b']],
    ['a value of whatever is there, or a part of its text', 'data', { contains: 'fruit' }, ['b', 'c']],
    ['a value of whatever is there that is no text', 'data', { contains: 2 }, ['b']],
    ['two things at once', 'title', { contains: 'apple', startsWith: 'Red' }, ['a']],
  ])('finds rows by %s', (_what, field, is, found) => {
    expect(
      names(
        notes()
          .where(field, is as Condition<unknown>)
          .ids(),
      ),
    ).toEqual(found);
  });

  it('refuses to compare with nothing, or with a field that no row has', () => {
    expect(() => notes().where('size', undefined as never)).toThrow("where('size') was given nothing to compare with");
    expect(() => notes().where('size', { gt: undefined })).toThrow('where(\'size\') was given nothing to compare "gt" with');
    expect(() => notes().where('size', { above: 1 } as never)).toThrow(`where('size') can't compare by "above"`);
    expect(() => notes().where('sise', 1).ids()).toThrow('sise');
  });

  it('finds rows by several fields, by their times and by what a function says', () => {
    expect(names(notes().where('state', 'open').where('size', { gte: 3 }).ids())).toEqual(['a', 'c']);
    expect(notes().where('createdAt', { gt: 0 }).count()).toBe(5);
    expect(
      names(
        notes()
          .filter(({ title, size }) => String(title).startsWith('red') || size === 2)
          .ids(),
      ),
    ).toEqual(['d', 'e']);
  });

  it('goes on from what a step found, whichever way it was found', () => {
    expect(names(notes().where('tags', { contains: 'fruit' }).where('size', { gt: 1 }).orderBy('size').ids())).toEqual(['a']);
    expect(names(notes().where('tags', { contains: 'fruit' }).orderBy('size').limit(1).ids())).toEqual(['b']);
  });
});

describe('order and cutting', () => {
  it('has rows in the order they were made, or by a field, those without it first', () => {
    expect(names(notes().ids())).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(names(notes().orderBy('size').ids())).toEqual(['e', 'b', 'd', 'a', 'c']);
    expect(names(notes().orderBy('size', 'desc').ids())).toEqual(['c', 'a', 'd', 'b', 'e']);
    expect(names(notes().orderBy('title').ids()), 'capitals first').toEqual(['c', 'a', 'd', 'b', 'e']);
    expect(names(notes().orderBy('title', 'asc', { locale: 'en' }).ids()), 'as people sort').toEqual(['c', 'd', 'b', 'a', 'e']);
  });

  it('cuts where it is said, whatever comes after, and two cuts in a row as one after the other', () => {
    const sized = () => notes().orderBy('size', 'desc');
    expect(names(sized().offset(1).limit(2).ids())).toEqual(['a', 'd']);
    expect(names(sized().limit(3).offset(1).ids())).toEqual(['a', 'd']);
    expect(names(sized().limit(4).limit(2).ids())).toEqual(['c', 'a']);
    expect(names(sized().limit(1).limit(4).ids())).toEqual(['c']);
    expect(names(sized().offset(1).offset(1).ids())).toEqual(['d', 'b', 'e']);
    expect(names(sized().limit(1).offset(3).ids())).toEqual([]);
    expect(names(notes().limit(3).where('state', 'open').ids()), 'of the first three').toEqual(['a', 'c']);
    expect(names(notes().limit(3).orderBy('size').ids()), 'the first three, by size').toEqual(['b', 'a', 'c']);
    expect([sized().limit(2).count(), sized().offset(4).exists(), sized().offset(5).exists()]).toEqual([2, true, false]);
  });

  it('can be gone on from more than once', () => {
    const open = notes().where('state', 'open');
    expect([open.limit(1).count(), open.count(), open.where('size', 5).count()]).toEqual([1, 3, 1]);
  });
});

describe('what is answered', () => {
  it('is rows, or the fields named beside the id', () => {
    expect(notes().where('size', 2).all()).toEqual([
      { id: id('d'), entityType: 'Note', title: 'blue boat', size: 2, createdAt: expect.any(Number), updatedAt: expect.any(Number) },
    ]);
    expect(notes().where('size', { lte: 2 }).all(['size', 'state', 'id'])).toEqual([
      { id: id('b'), size: 1, state: 'done' },
      { id: id('d'), size: 2 },
    ]);
    expect(notes().orderBy('size', 'desc').first(['title'])).toEqual({ id: id('c'), title: 'Apple pie' });
    expect(notes().first(['entityType'])).toEqual({ id: id('a'), entityType: 'Note' });
    expect(notes().first([])).toEqual({ id: id('a') });
    expect(notes().where('size', 99).first()).toBeNull();
    expect(notes().limit(0).first()).toBeNull();
  });

  it('is groups by a value', () => {
    expect(notes().groupCounts('state')).toEqual(
      new Map([
        ['open', 3],
        ['done', 1],
        [null, 1],
      ] as [string | null, number][]),
    );
    expect(names(notes().groupBy('state').get(null)!)).toEqual(['d']);
  });
});

describe('ids', () => {
  it('are answered in their order, once each, without those in the trash or of no row', () => {
    const asked = [id('d'), id('gone'), id('a'), id('missing'), id('d')];
    expect(names(ears.query.ids(asked).ids())).toEqual(['d', 'a']);
    expect(
      names(
        ears.query
          .ids(asked, { includeTrashed: true })
          .all()
          .map((row) => row.id),
      ),
    ).toEqual(['d', 'gone', 'a']);
    expect(ears.query.ids([]).all()).toEqual([]);
  });

  it('are of several entities, and narrowed to one', () => {
    const both = ears.query.ofTypes(['Folder', 'Note']);
    expect(both.count()).toBe(8);
    expect(names(both.ofType('Folder').ids())).toEqual(['top', 'mid', 'low']);
    expect(ears.query.allEntities().count()).toBe(8);
    expect(ears.query.allEntities({ includeTrashed: true }).count()).toBe(9);
    expect(names(ears.query.allEntities().limit(2).ofType('Note').ids()), 'of the first two').toEqual(['a', 'b']);
  });
});

describe('entities that hold a field of one name as different kinds, as those of two packs may', () => {
  let both: AppEars;
  const task = (suffix: string) => `Task-${suffix}` as Id;
  const page = (suffix: string) => `Page-${suffix}` as Id;
  const all = () => both.query.ids([task('b'), page('a'), task('a'), 'Nothing-a' as Id]);

  beforeAll(() => {
    const search = { title: 1 };
    ({ ears: both } = _openTestDatabase({
      entityTypes: ['Task', 'Page'],
      relationKinds: ['has'],
      rowRules: {
        Task: { fields: { title: { type: 'string' }, state: { type: 'enum', values: ['open', 'done'] } }, search },
        Page: { fields: { title: { type: 'string' }, state: { type: 'number' } }, search },
      },
    }));
    both.create('Task', { id: task('a'), title: 'red fish', state: 'open' });
    both.create('Task', { id: task('b'), title: 'blue fish', state: 'done' });
    both.create('Page', { id: page('a'), title: 'red fish', state: 2 });
    both.link(page('a'), 'has', task('b'));
    both.link(page('a'), 'has', task('a'));
  });

  it('are read from ids and links by the entity that each is of', () => {
    const tasks = all().ofType('Task');
    expect(tasks.all(['state'])).toEqual([
      { id: task('b'), state: 'done' },
      { id: task('a'), state: 'open' },
    ]);
    expect(tasks.where('state', 'open').ids()).toEqual([task('a')]);
    expect(tasks.orderBy('state', 'desc').ids()).toEqual([task('a'), task('b')]);
    expect(tasks.groupCounts('state')).toEqual(
      new Map([
        ['done', 1],
        ['open', 1],
      ]),
    );
    expect(both.query.ids(page('a')).first(['state'])).toEqual({ id: page('a'), state: 2 });
    expect(both.query.ids(page('a')).out('has').where('state', { ne: 'open' }).ids()).toEqual([task('b')]);
    expect(both.query.ids(page('a')).descendants('has').all(['state'])).toHaveLength(2);
  });

  it('are searched by the index of the one that is asked for, their scores kept', () => {
    const found = all().ofType('Task').search('red').hits();
    expect(found).toMatchObject([{ id: task('a'), score: expect.any(Number) }]);
    expect(both.query.of('Task').search('fish').ofType('Task').hits()).toHaveLength(2);
  });

  it('are nothing to a query without ids, whatever it asks', () => {
    for (const none of [both.query.ids([]), both.query.ids('Nothing-a' as Id), all().ofType('Task').where('state', 'open').out('has')]) {
      expect(none.where('state', 1).orderBy('state').offset(1).limit(2).all(['state'])).toEqual([]);
      expect(none.search('red').hits()).toEqual([]);
      expect(none.ofType('Task').first()).toBeNull();
      expect([none.count(), none.exists(), none.groupBy('state').size, none.groupCounts('state').size]).toEqual([0, false, 0, 0]);
      expect(none.explain()).toMatchObject({ accessPath: 'Empty', rowsScanned: 0 });
    }
  });

  it('are refused together, since no value could be compared with both', () => {
    expect(() => all().where('state', 'open').ids()).toThrow('scope the query to types that agree');
  });
});

describe('links', () => {
  const from = (...suffixes: string[]) => ears.query.ids(suffixes.map((suffix) => `Folder-${suffix}` as Id));

  it('lead to rows in the order they were linked, once each, past those in the trash', () => {
    expect(names(from('top').out('has').ids())).toEqual(['c', 'mid', 'a']);
    expect(names(from('top', 'mid').out('has', 'Note').ids())).toEqual(['c', 'a']);
    expect(names(from('mid').out('has').ids())).toEqual(['low', 'a']);
    expect(names(ears.query.ids(id('a')).in('has', 'Folder').ids())).toEqual(['top', 'mid']);
    expect(names(from('top').out('has').where('size', { gt: 3 }).ids())).toEqual(['c']);
    expect(from('top').out(['near', 'has'], ['Note']).count()).toBe(2);
  });

  it('are walked nearest first, to a depth, and never back to where they started', () => {
    expect(names(from('top').descendants('has').ids())).toEqual(['c', 'mid', 'a', 'low', 'b']);
    expect(names(from('top').descendants('has', 'Folder', { depth: 1 }).ids())).toEqual(['mid']);
    expect(names(from('top').descendants('has', 'Note').ids()), 'through folders').toEqual(['c', 'a', 'b']);
    expect(names(ears.query.ids(id('b')).ancestors('has').ids())).toEqual(['low', 'mid', 'top']);
    expect(names(ears.query.ids(id('a')).descendants('near').ids()), 'a circle ends').toEqual(['b']);
    expect(from('low').ancestors('has').ofType('Note').ids()).toEqual([]);
  });

  it('narrow the rows to those that have one, or none', () => {
    const folders = () => ears.query.of('Folder');
    expect(
      names(
        folders()
          .hasNoLink({ relKinds: ['has'], dir: 'in' })
          .ids(),
      ),
    ).toEqual(['top']);
    expect(
      names(
        folders()
          .hasLink({ relKinds: ['has'], targetId: id('a') })
          .ids(),
      ),
    ).toEqual(['top', 'mid']);
    expect(
      names(
        notes()
          .hasLink({ dir: 'in', relKinds: ['has'] })
          .ids(),
      ),
    ).toEqual(['a', 'b', 'c']);
    expect(names(notes().hasNoLink({ dir: 'both' }).ids())).toEqual(['d', 'e']);
  });

  it('are not looked for when the row at the other end is missing', () => {
    for (const targetId of [undefined, null as never]) {
      expect(() => notes().hasLink({ dir: 'in', targetId })).toThrow('hasLink() was given no row as its targetId');
      expect(() => notes().hasNoLink({ dir: 'in', targetId })).toThrow('hasNoLink() was given no row as its targetId');
    }
  });

  it('are answered themselves, with what they carry', () => {
    expect(from('top').outEdges('has', 'Folder')).toEqual([
      { relKind: 'has', sourceId: 'Folder-top', targetId: 'Folder-mid', weight: 1, info: 'first' },
    ]);
    expect(
      from('mid')
        .outEdges('has')
        .map(({ targetId }) => targetId),
    ).toEqual(['Folder-low', id('a')]);
    expect(
      ears.query
        .ids(id('a'))
        .inEdges(['has', 'near'])
        .map(({ sourceId }) => sourceId),
    ).toEqual(['Folder-top', 'Folder-mid', id('b')]);
  });
});

describe('search', () => {
  it('finds the rows with every word, or with any, the last one as it is typed, and none in the trash', () => {
    expect(names(notes().search('RED apple').ids())).toEqual(['a']);
    expect(names(notes().search('red apple', { requireAll: false }).ids()).sort()).toEqual(['a', 'c', 'e']);
    expect(names(notes().search('gree', { prefix: true }).ids())).toEqual(['b']);
    expect(notes().search('gree').count()).toBe(0);
    expect(names(notes().search('boat').where('state', 'open').ids())).toEqual(['e']);
  });

  it('answers how well each fits and where the words are', () => {
    const [hit, ...others] = notes()
      .search('apple pie')
      .hits({ fields: ['title'], highlights: true });
    expect(others).toEqual([]);
    expect(hit).toEqual({
      id: id('c'),
      score: expect.any(Number),
      row: { id: id('c'), title: 'Apple pie' },
      highlights: {
        title: [
          [0, 0, 5],
          [0, 6, 9],
        ],
      },
    });
    expect(hit!.score).toBeGreaterThan(0);
    expect(() => notes().hits()).toThrow('hits() answers what search');
  });
});

it('says how the rows are found: by the index of the fields asked for, or by reading every row', () => {
  // All that is asked of the rows goes to the database at once, whichever comes first, or it would read each open note
  for (const byIndex of [notes().where('state', 'open').where('size', 3), notes().where('size', 3).where('state', 'open')]) {
    expect(byIndex.explain()).toMatchObject({ indexes: ['state+size'], rowsScanned: 0, rowsReturned: 1 });
  }
  const byRow = notes().where('title', { startsWith: 'A' });
  expect(byRow.explain()).toEqual({
    accessPath: expect.any(String),
    indexes: [],
    rowsScanned: notes().count(),
    linksScanned: 0,
    rowsReturned: byRow.count(),
  });
});
