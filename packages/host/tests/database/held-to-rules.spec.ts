// A database outlives the definitions it was written under: a pack is updated, or gone. What becomes of the rows there are,
// each time the database is held to the rules of the packs that run.
import * as path from 'node:path';
import type { DataRules, Ears, RowRules } from '@apackdev/sdk/ears';
import { _factsOf } from '@apackdev/sdk/runtime/internals';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabaseStore } from '../../src/database/open.ts';
import { removeTempDirs, tempDir } from './fixtures.ts';

let dir: string;
beforeEach(() => void (dir = path.join(tempDir('held-to-rules-'), 'db')));
afterEach(removeTempDirs);

/** What `use` answers of the database once it is held to these entities */
function under<T>(entities: Record<string, RowRules>, use: (ears: Ears) => T, relations: DataRules['relations'] = {}): T {
  const rules = { entities, relations };
  using store = openDatabaseStore({ path: dir, schema: { dataRules: () => rules, rowFacts: _factsOf(rules) } });
  return use(store.ears);
}

const text = { type: 'string' } as const;
const mood = (...values: string[]) => ({ type: 'enum', values }) as const;

it('has the rows from before a field was declared, without it, and they take it when it is written', () => {
  const id = under({ Memo: { fields: { title: text } } }, (ears) => ears.create('Memo', { title: 'Old' }));
  under({ Memo: { fields: { title: text, body: text }, indexes: ['body'] } }, (ears) => {
    expect(ears.query.of('Memo').where('body', { isNull: true }).ids()).toEqual([id]);
    ears.update(id, { title: 'Older' });
    expect(ears.get(id)).not.toHaveProperty('body');
    ears.update(id, { body: 'Hello' });
    expect(ears.query.of('Memo').where('body', 'Hello').ids()).toEqual([id]);
    expect(() => ears.create('Memo', { title: 'New' })).toThrow('always has "body"');
  });
});

it('keeps what rows hold in a field that is declared no more, and finds them by it again once it is', () => {
  const id = under({ Memo: { fields: { title: text, body: text } } }, (ears) => ears.create('Memo', { title: 'Memo', body: 'Hello' }));
  under({ Memo: { fields: { title: text } } }, (ears) => {
    ears.update(id, { title: 'Renamed' });
    expect(ears.get(id)).toMatchObject({ title: 'Renamed', body: 'Hello' });
  });
  under({ Memo: { fields: { title: text, body: text }, indexes: ['body'] } }, (ears) => {
    expect(ears.query.of('Memo').where('body', 'Hello').ids()).toEqual([id]);
  });
});

it('has the rows and links of a pack that is gone, and finds them as before', () => {
  const tag = under(
    { Memo: { fields: { title: text } }, Tag: { fields: { name: text }, indexes: ['name'] } },
    (ears) => {
      const made = ears.create('Tag', { name: 'red' });
      ears.link(ears.create('Memo', { title: 'Tagged' }), 'tagged', made);
      return made;
    },
    { tagged: {} },
  );
  under({ Memo: { fields: { title: text } } }, (ears) => {
    expect(ears.query.of('Tag').where('name', 'red').ids()).toEqual([tag]);
    expect(ears.query.ids(tag).in('tagged').all()).toMatchObject([{ title: 'Tagged' }]);
    const { types, relations } = ears.catalog();
    expect(types).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Tag', count: 1 })]));
    expect(relations).toEqual(['tagged']);
    ears.update(tag, { name: 'blue' });
    expect(ears.query.of('Tag').where('name', 'blue').explain().indexes).toEqual(['name']);
  });
});

it('takes a choice more, and keeps the rows of one that is no choice any more', () => {
  const id = under({ Memo: { fields: { mood: mood('calm', 'wild') } } }, (ears) => ears.create('Memo', { mood: 'wild' }));
  under({ Memo: { fields: { mood: mood('calm', 'glad') } } }, (ears) => {
    expect(ears.query.of('Memo').where('mood', 'wild').ids()).toEqual([id]);
    expect(ears.getField(ears.create('Memo', { mood: 'glad' }), 'mood')).toBe('glad');
    expect(() => ears.create('Memo', { mood: 'sour' })).toThrow("for 'mood'");
  });
});

it('refuses a field of another kind while a row holds anything in it, one in the trash too, and leaves the data as it was', () => {
  const before = { Memo: { fields: { size: text }, indexes: ['size'] } };
  const id = under(before, (ears) => {
    const made = ears.create('Memo', { size: 'large' });
    ears.trash(made);
    return made;
  });
  const after = { Memo: { fields: { size: { type: 'number' } }, indexes: ['size'] } } as const;
  expect(() => under(after, () => {})).toThrow('The field "size" of Memo is a number now, and its rows hold text in it.');
  under(before, (ears) => {
    expect(ears.query.of('Memo', { includeTrashed: true }).where('size', 'large').ids()).toEqual([id]);
    ears.destroy(id);
  });
  under(after, (ears) => {
    ears.create('Memo', { size: 3 });
    expect(ears.query.of('Memo').where('size', { gt: 2 }).count()).toBe(1);
  });
});

it('finds by a search from the first row on, in data that has just begun', () => {
  under({ Memo: { fields: { title: text }, search: { title: 1 } } }, (ears) => {
    expect(ears.query.of('Memo').search('hello').count()).toBe(0);
    const id = ears.create('Memo', { title: 'Hello there' });
    expect(ears.query.of('Memo').search('hello').ids()).toEqual([id]);
  });
});
