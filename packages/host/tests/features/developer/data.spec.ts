// What the Data page reads: every type and its rows, whatever pack they are of.
import { beforeEach, describe, expect, it } from 'vitest';
import { boundEars } from '@apackdev/sdk/ears';
import { _testData, resetTestData, startTestRuntime } from '@apackdev/sdk/testing';
import { cellOf, type RowsRequest } from '../../../src/features/developer/data.ts';
import { deleteRow, readCatalog, readRow, readRows } from '../../../src/features/developer/be/data.ts';

const optional = <T extends object>(field: T) => ({ ...field, optional: true, nullable: true });
startTestRuntime({
  rowRules: {
    Memo: {
      fields: {
        title: optional({ type: 'string' }),
        rank: optional({ type: 'number' }),
        zeta: optional({ type: 'number' }),
        alpha: optional({ type: 'boolean' }),
        state: optional({ type: 'string' }),
        data: optional({ type: 'any' }),
        body: optional({ type: 'any' }),
      },
    },
    Tag: { fields: { name: optional({ type: 'string' }), count: optional({ type: 'number' }) } },
  },
  relationKinds: ['tagged'],
  relationRules: { follows: {}, tagged: { weighted: true } },
});
beforeEach(() => resetTestData());

type Fields = Record<string, unknown>;
const add = (type: string, fields: Fields) => boundEars().create(type, fields);
const rowsOf = (request: Partial<RowsRequest> = {}) => readRows({ type: 'Memo', from: 0, count: 50, ...request })!;
/** What the rows of a page have in one column */
const column = (page: ReturnType<typeof rowsOf>, field = 'title') => {
  const at = page.fields.indexOf(field);
  return page.rows.map(({ cells }) => cells[at]?.text);
};

describe('what the database holds', () => {
  it('is every type with how many rows it has and what they have, and every kind of link', () => {
    const memo = add('Memo', { title: 'One', rank: 1 });
    boundEars().trash(add('Memo', { title: 'Thrown away' }));
    boundEars().link(memo, 'tagged', add('Tag', { name: 'red' }));

    const { types, relations } = readCatalog();

    expect(types.find(({ name }) => name === 'Memo')).toMatchObject({ rows: 1, fields: expect.arrayContaining(['title', 'rank']) });
    expect(types.find(({ name }) => name === 'Tag')).toMatchObject({ rows: 1 });
    expect(relations).toEqual(['follows', 'tagged']);
    expect(rowsOf().total, 'the list says another number of rows than their table').toBe(1);
  });
});

describe('the rows of a type', () => {
  it('are the newest first, or ordered by a field, a page at a time', () => {
    for (const rank of [3, 1, 2]) add('Memo', { title: `rank ${rank}`, rank });

    expect(column(rowsOf())).toEqual(['rank 2', 'rank 1', 'rank 3']);
    expect(column(rowsOf({ sort: { by: 'rank' } }))).toEqual(['rank 1', 'rank 2', 'rank 3']);
    expect(column(rowsOf({ sort: { by: 'rank', isDescending: true } }))).toEqual(['rank 3', 'rank 2', 'rank 1']);
    const second = rowsOf({ sort: { by: 'rank' }, from: 1, count: 1 });
    expect(column(second)).toEqual(['rank 2']);
    expect(second.total).toBe(3);
    expect(column(rowsOf({ from: 3 }))).toEqual([]);
  });

  it('have their id and what they are called in front, and no cell for what they lack', () => {
    add('Memo', { zeta: 1, title: 'One', alpha: false });
    add('Memo', { title: 'Two', alpha: null });

    const { fields, rows } = rowsOf();

    expect(fields.slice(0, 2)).toEqual(['id', 'title']);
    expect(fields.slice(-2)).toEqual(['createdAt', 'updatedAt']);
    expect(rows.map(({ cells }) => [cells[fields.indexOf('alpha')], cells[fields.indexOf('zeta')]])).toEqual([
      [{ kind: 'null', text: 'null' }, null],
      [
        { kind: 'boolean', text: 'false' },
        { kind: 'number', text: '1' },
      ],
    ]);
  });

  it('are none for a type nobody declares any more', () => {
    expect(readRows({ type: 'Gone', from: 0, count: 10 })).toBeNull();
  });

  it('are found by the words in them, or in one field', () => {
    add('Memo', { title: 'Buy milk', state: 'open', data: { shop: 'Corner' } });
    add('Memo', { title: 'Open the shop', state: 'done' });
    add('Memo', { title: 'Read', state: 'open' });

    expect(column(rowsOf({ filter: 'shop' }))).toEqual(['Open the shop', 'Buy milk']);
    expect(column(rowsOf({ filter: 'state:open' }))).toEqual(['Read', 'Buy milk']);
    expect(column(rowsOf({ filter: 'state:open -milk' }))).toEqual(['Read']);
    const page = rowsOf({ filter: 'open', count: 1 });
    expect(page).toMatchObject({ total: 3 });
    expect(page).not.toHaveProperty('searched');
    expect(column(page)).toEqual(['Read']);
  });

  it('are not found by the name of a field or of their type, which all of them have', () => {
    const id = add('Memo', { title: 'One' });
    expect(rowsOf({ filter: 'title' }).total).toBe(0);
    expect(rowsOf({ filter: 'memo' }).total).toBe(0);
    expect(rowsOf({ filter: id }).total).toBe(1);
    expect(rowsOf({ filter: `id:${id}` }).total).toBe(1);
  });

  it('say how many were looked through when there are more', () => {
    const { engine, ears } = _testData();
    engine.batch((batch) => {
      for (let index = 0; index < 5_010; index++) batch.create('Memo', { title: `memo number ${index}`, createdAt: ears.now() });
    });

    const page = rowsOf({ filter: 'number', count: 2 });

    expect(page).toMatchObject({ total: 5_000, searched: 5_000 });
    expect(column(page)).toEqual(['memo number 5009', 'memo number 5008']);
    expect(rowsOf({ count: 1 }).total).toBe(5_010);
  });

  it('in the trash are apart from the others', () => {
    add('Memo', { title: 'Kept' });
    boundEars().trash(add('Memo', { title: 'Thrown away' }));

    expect(column(rowsOf())).toEqual(['Kept']);
    expect(rowsOf().total).toBe(1);
    expect(column(rowsOf({ isInTrash: true }))).toEqual(['Thrown away']);
    expect(column(rowsOf({ isInTrash: true, filter: 'thrown' }))).toEqual(['Thrown away']);
    expect(rowsOf({ isInTrash: true }).total).toBe(1);
  });
});

describe('a row', () => {
  it('has all its fields, and what it is linked to in both directions', () => {
    const ears = boundEars();
    const first = add('Memo', { title: 'First', body: { lines: [0, false, ''] } });
    const second = add('Memo', { title: 'Second' });
    const red = add('Tag', { name: 'red' });
    const plain = add('Tag', { count: 1 });
    ears.link(first, 'tagged', red, { info: { by: 'hand' } });
    ears.link(first, 'tagged', plain, { weight: 2 });
    ears.link(second, 'follows', first);

    const row = readRow({ id: first })!;

    expect(row).toMatchObject({ id: first, type: 'Memo', isInTrash: false });
    expect(row.fields.map(({ name }) => name)).toEqual(['title', 'body', 'createdAt', 'updatedAt']);
    expect(row.fields[1]).toEqual({ name: 'body', value: { lines: [0, false, ''] } });
    expect(row.links).toEqual([
      {
        kind: 'tagged',
        direction: 'out',
        count: 2,
        rows: [
          { id: red, type: 'Tag', title: 'red', info: { by: 'hand' } },
          { id: plain, type: 'Tag', weight: 2 },
        ],
      },
      { kind: 'follows', direction: 'in', count: 1, rows: [{ id: second, type: 'Memo', title: 'Second' }] },
    ]);
  });

  it('names what it is linked to in the trash as well', () => {
    const ears = boundEars();
    const memo = add('Memo', { title: 'One' });
    const old = add('Tag', { name: 'old' });
    ears.link(memo, 'tagged', old);
    ears.trash(old);
    expect(readRow({ id: memo })!.links[0]).toMatchObject({ count: 1, rows: [{ id: old, title: 'old', isInTrash: true }] });
  });

  it('names the first of many links and counts them all', () => {
    const ears = boundEars();
    const memo = add('Memo', { title: 'Popular' });
    ears.transact(() => {
      for (let index = 0; index < 60; index++) ears.link(add('Memo', { title: `${index}` }), 'follows', memo);
    });
    const [follows] = readRow({ id: memo })!.links;
    expect(follows).toMatchObject({ count: 60 });
    expect(follows!.rows).toHaveLength(50);
  });

  it('is there from the trash too, and says so; one that was deleted is not', () => {
    const memo = add('Memo', { title: 'One' });
    boundEars().trash(memo);
    expect(readRow({ id: memo })).toMatchObject({ isInTrash: true });
    boundEars().destroy(memo);
    expect(readRow({ id: memo })).toBeNull();
    expect(readRow({ id: 'not an id' })).toBeNull();
  });

  it('shows the start of a value that is very long, and how long it is', () => {
    const memo = add('Memo', { title: 'x'.repeat(300_000), rank: 1 });
    const [title, rank] = readRow({ id: memo })!.fields;
    expect(title!.value).toHaveLength(200_001);
    expect(title!.size).toBe(300_000);
    expect(rank).toEqual({ name: 'rank', value: 1 });
  });
});

describe('deleting a row', () => {
  it('takes its links along, and says whether there was one', () => {
    const memo = add('Memo', { title: 'One' });
    const red = add('Tag', { name: 'red' });
    boundEars().link(memo, 'tagged', red);

    expect(deleteRow({ id: red })).toBe(true);

    expect(readRow({ id: red })).toBeNull();
    expect(readRow({ id: memo })!.links).toEqual([]);
    expect(deleteRow({ id: red })).toBe(false);
  });
});

describe('a cell', () => {
  const isType = (name: string) => name === 'Memo';
  it.each<[unknown, string, ReturnType<typeof cellOf>]>([
    ['', 'title', { kind: 'text', text: '' }],
    [0, 'rank', { kind: 'number', text: '0' }],
    [false, 'done', { kind: 'boolean', text: 'false' }],
    [null, 'title', { kind: 'null', text: 'null' }],
    [['a', 1], 'tags', { kind: 'list', text: '["a",1]' }],
    [{ a: { b: null } }, 'data', { kind: 'object', text: '{"a":{"b":null}}' }],
    [1_798_042_175_199, 'createdAt', { kind: 'time', text: '1798042175199' }],
    [1_798_042_175_199, 'responseTimestamp', { kind: 'time', text: '1798042175199' }],
    [1_798_042_175_199, 'at', { kind: 'time', text: '1798042175199' }],
    [1_798_042_175_199, 'seat', { kind: 'number', text: '1798042175199' }],
    [12, 'closedAt', { kind: 'number', text: '12' }],
    ['Memo-my0bvxlr', 'next', { kind: 'row', text: 'Memo-my0bvxlr' }],
    ['Other-my0bvxlr', 'next', { kind: 'text', text: 'Other-my0bvxlr' }],
    ['Memo-ry of a day', 'title', { kind: 'text', text: 'Memo-ry of a day' }],
  ])('shows %j as what it is', (value, field, cell) => {
    expect(cellOf(value, field, isType)).toEqual(cell);
  });

  it('shows how a long value starts', () => {
    expect(cellOf('x'.repeat(500), 'title', isType).text).toBe(`${'x'.repeat(200)}…`);
    const { text } = cellOf(
      Array.from({ length: 100_000 }, () => ({ text: 'x'.repeat(100) })),
      'items',
      isType,
    );
    expect(text).toHaveLength(201);
    expect(text.startsWith('[{"text":"xxx')).toBe(true);
  });
});
