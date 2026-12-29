// What a write keeps of a row beside its fields: its id, its times, its short code, what it starts with, and a trash
// that says since when, where a row can be written to and linked as anywhere else.
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { isEarsError, type AppEars, type EARS, type RowRules } from '../../src/ears/index.ts';
import { _openTestDatabase } from '../../src/testing/index.ts';

const at = { time: 1000 };
const clock = { now: () => at.time, after: () => () => {} };
let ears: AppEars;
let engine: ReturnType<typeof _openTestDatabase>['engine'];
const RULES: Record<string, RowRules> = {
  Note: {
    shortCode: 'NTE',
    fields: {
      title: { type: 'string' },
      state: { type: 'enum', values: ['open', 'done'] },
      body: { type: 'string', optional: true },
      due: { type: 'number', optional: true, nullable: true },
      tags: { type: 'list', of: { type: 'string' }, optional: true },
    },
  },
  Folder: { fields: { name: { type: 'string', optional: true } } },
};

beforeEach(() => {
  at.time = 1000;
  ({ ears, engine } = _openTestDatabase({
    entityTypes: ['Note', 'Folder', 'Loose'],
    relationKinds: ['has', 'near'],
    relationRules: { has: { acyclic: true }, near: { weighted: true } },
    rowRules: RULES,
    rows: {
      rulesOf: (type) => RULES[type],
      defaultsOf: (type) => (type === 'Note' ? { state: 'open' } : undefined),
    },
    clock,
  }));
});

const codeOf = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return isEarsError(error) ? error.code : `not the data's: ${String(error)}`;
  }
  return undefined;
};
const note = (fields: Record<string, unknown> = {}) => ears.create('Note', { title: 'a', ...fields });
const missing = 'Note-missing' as EARS.EntityId;

describe('create', () => {
  it('answers an id that starts with the type, stamps the row and fills in what it starts with', () => {
    const id = note();
    expect(id).toMatch(/^Note-./);
    expect(ears.get(id)).toEqual({
      id,
      entityType: 'Note',
      title: 'a',
      state: 'open',
      shortCode: 'NTE-1',
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  it('takes the id, the times and the code that a row brings, and refuses those of another entity', () => {
    const id = note({ id: 'Note-mine', createdAt: 5, updatedAt: 7, shortCode: 'NTE-12' });
    expect(ears.get(id)).toMatchObject({ id: 'Note-mine', createdAt: 5, updatedAt: 7, shortCode: 'NTE-12' });
    expect(ears.getField(note(), 'shortCode'), 'the next follows the highest').toBe('NTE-13');
    note({ shortCode: 'NTE-3' });
    expect(ears.getField(note(), 'shortCode'), 'and a lower one turns nothing back').toBe('NTE-14');
    expect(ears.getField(note({ createdAt: 5 }), 'updatedAt'), 'a row that was never changed').toBe(5);

    expect(codeOf(() => note({ id: 'Folder-1' }))).toBe('TYPE_MISMATCH');
    expect(codeOf(() => note({ id: 'Note-' }))).toBe('TYPE_MISMATCH');
    expect(codeOf(() => note({ id: 'Note-mine' }))).toBe('ENTITY_ALREADY_EXISTS');
    for (const code of ['NTE-0', 'NTE-01', 'NTE-x', 'ABC-1', 4])
      expect(
        codeOf(() => note({ shortCode: code })),
        String(code),
      ).toBe('INVALID_ARGUMENT');
    expect(codeOf(() => ears.create('Folder', { shortCode: 'FLD-1' }))).toBe('INVALID_ARGUMENT');
  });

  it('takes the time from `Date` as it is by then, which a test may have put another in the place of', () => {
    const { ears: onSystemTime } = _openTestDatabase({ entityTypes: ['Loose'] });
    vi.useFakeTimers({ toFake: ['Date'], now: 5000 });
    onTestFinished(() => void vi.useRealTimers());
    expect(onSystemTime.get(onSystemTime.create('Loose', {}))).toMatchObject({ createdAt: 5000, updatedAt: 5000 });
  });

  it('refuses what the data writes itself, and a row its entity does not allow', () => {
    for (const name of ['trashedAt', 'entityType', 'embeddedBy'])
      expect(
        codeOf(() => note({ [name]: 1 })),
        name,
      ).toBe('INVALID_ARGUMENT');
    expect(() => ears.create('Note', {})).toThrow('create(\'Note\'): a row of it always has "title"');
    for (const fields of [{ title: null }, { state: 'elsewhere' }, { title: 1 }]) {
      expect(
        codeOf(() => note(fields)),
        JSON.stringify(fields),
      ).toBe('VALIDATION_FAILED');
    }
    expect(codeOf(() => note({ unheard: 1 }))).toBe('UNKNOWN_FIELD');
    expect(ears.query.of('Note', { includeTrashed: true }).count()).toBe(0);
    expect(ears.getField(note(), 'shortCode'), 'none of those took a number').toBe('NTE-1');
  });

  it('tells a field that holds null from one that is absent, where it may be either', () => {
    const id = note({ due: null, body: null, tags: undefined });
    expect(ears.get(id)).toHaveProperty('due', null);
    expect(ears.get(id)).not.toHaveProperty('body');
    expect(ears.get(id)).not.toHaveProperty('tags');
  });
});

describe('update', () => {
  it('changes what is given, clears with null, leaves out undefined and stamps the row, unless it is no edit', () => {
    const id = note({ body: 'b', due: 3 });
    at.time = 2000;
    ears.update(id, { title: undefined, body: null, due: null });
    expect(ears.get(id)).toMatchObject({ title: 'a', due: null, createdAt: 1000, updatedAt: 2000 });
    expect(ears.get(id)).not.toHaveProperty('body');
    at.time = 3000;
    ears.update(id, { title: 'seen' }, { touch: false });
    expect(ears.get(id)).toMatchObject({ title: 'seen', updatedAt: 2000 });
    ears.update(id, { title: 'seen' });
    expect(ears.getField(id, 'updatedAt'), 'the same again is an edit still').toBe(3000);
    at.time = 4000;
    const before = ears.lastCommit();
    ears.update(id, { title: undefined });
    expect([ears.getField(id, 'updatedAt'), ears.lastCommit()], 'nothing given is none').toEqual([3000, before]);
  });

  it('changes a row that is older than a field it should have, and leaves it without that one', () => {
    const id = engine.create('Note', { state: 'open', createdAt: 1, updatedAt: 1 }, 'Note-old') as EARS.EntityId;
    ears.update(id, { body: 'b' });
    expect(ears.get(id)).toMatchObject({ body: 'b', state: 'open' });
    expect(ears.get(id)).not.toHaveProperty('title');
  });

  it('refuses a row that is not there, a required field cleared and what the data writes itself', () => {
    const id = note();
    expect(codeOf(() => ears.update(missing, { title: 'b' }))).toBe('ENTITY_NOT_FOUND');
    expect(codeOf(() => ears.update(missing, {}))).toBe('ENTITY_NOT_FOUND');
    expect(codeOf(() => ears.update(id, { title: null }))).toBe('VALIDATION_FAILED');
    expect(codeOf(() => ears.upsert('Note', { id, title: null }))).toBe('VALIDATION_FAILED');
    for (const name of ['id', 'entityType', 'createdAt', 'updatedAt', 'trashedAt', 'shortCode']) {
      expect(
        codeOf(() => ears.update(id, { [name]: 1 })),
        name,
      ).toBe('INVALID_ARGUMENT');
    }
    expect(ears.getField(id, 'title')).toBe('a');
  });
});

describe('upsert', () => {
  it('creates a row under the id, then changes it, and never its times or code', () => {
    const id = ears.upsert('Note', { id: 'Note-1' as EARS.EntityId, title: 'first' });
    expect(ears.get(id)).toMatchObject({ title: 'first', state: 'open', shortCode: 'NTE-1' });
    ears.update(id, { state: 'done' });
    at.time = 2000;
    expect(ears.upsert('Note', { id, title: 'second', shortCode: 'NTE-1' })).toBe(id);
    expect(ears.get(id), 'a default is for a new row').toMatchObject({ title: 'second', state: 'done', createdAt: 1000, updatedAt: 2000 });
    expect(codeOf(() => ears.upsert('Note', { id, title: 'c', createdAt: 5 }))).toBe('INVALID_ARGUMENT');
    expect(codeOf(() => ears.upsert('Note', { id, title: 'c', shortCode: 'NTE-9' }))).toBe('INVALID_ARGUMENT');
    expect(codeOf(() => ears.upsert('Folder', { id }))).toBe('TYPE_MISMATCH');
  });
});

describe('the trash', () => {
  it('takes a row out of every query with its links, says since when, and gives both back', () => {
    const [folder, id] = [ears.create('Folder'), note()];
    ears.link(folder, 'has', id);
    at.time = 2000;
    ears.trash(id);
    at.time = 3000;
    ears.trash(id);
    expect(ears.get(id), 'the first time counts').toMatchObject({ trashedAt: 2000, updatedAt: 1000 });
    expect(ears.query.of('Note').ids()).toEqual([]);
    expect(ears.query.ids(id).ids()).toEqual([]);
    expect(ears.query.of('Note', { includeTrashed: true }).ids()).toEqual([id]);
    expect(ears.query.ids(folder).out('has').ids()).toEqual([]);

    ears.restore(id);
    ears.restore(id);
    expect(ears.get(id)).not.toHaveProperty('trashedAt');
    expect(ears.query.ids(folder).out('has').ids()).toEqual([id]);
    ears.trash(id, 77);
    expect(ears.getField(id, 'trashedAt')).toBe(77);
    for (const write of [ears.trash, ears.restore]) expect(codeOf(() => write(missing))).toBe('ENTITY_NOT_FOUND');
  });

  it('has rows that can be written to, linked and unlinked as they are', () => {
    const [folder, other, id] = [ears.create('Folder'), ears.create('Folder'), note()];
    ears.link(folder, 'has', id);
    ears.trash(id, 50);
    ears.update(id, { title: 'b', body: 'text' });
    ears.link(other, 'has', id);
    ears.unlink(folder, 'has', id);
    expect(ears.get(id)).toMatchObject({ title: 'b', body: 'text', trashedAt: 50 });
    expect(ears.query.of('Note').exists(), 'still there').toBe(false);
    ears.restore(id);
    expect([ears.query.ids(folder).out('has').ids(), ears.query.ids(other).out('has').ids()]).toEqual([[], [id]]);
  });

  it('is left for good by destroy, which takes the links along', () => {
    const [folder, id] = [ears.create('Folder'), note()];
    ears.link(folder, 'has', id);
    ears.trash(id);
    ears.destroy(id);
    expect([ears.get(id), ears.getField(id, 'title')]).toEqual([null, undefined]);
    expect(ears.query.ids(folder).outEdges('has')).toEqual([]);
  });
});

describe('links', () => {
  it('join a pair once, keep what a later link does not say, and stand last when it changes them', () => {
    const [folder, a, b] = [ears.create('Folder'), note(), note()];
    ears.link(folder, 'near', a, { info: { by: 'me' } });
    ears.link(folder, 'near', b);
    ears.link(folder, 'near', a);
    const edges = () =>
      ears.query
        .ids(folder)
        .outEdges('near')
        .map(({ targetId, weight, info }) => [targetId, weight, info]);
    expect(edges(), 'the same again changes nothing').toEqual([
      [a, 1, { by: 'me' }],
      [b, 1, null],
    ]);
    ears.link(folder, 'near', a, { weight: 3 });
    expect(edges()).toEqual([
      [b, 1, null],
      [a, 3, { by: 'me' }],
    ]);
    ears.unlink(folder, 'near', a);
    ears.unlink(folder, 'near', a);
    expect(edges()).toEqual([[b, 1, null]]);
    ears.link(folder, 'has', a);
    ears.unlinkAll(folder, 'near');
    expect(
      ears.query
        .ids(folder)
        .outEdges(['near', 'has'])
        .map(({ relKind }) => relKind),
    ).toEqual(['has']);
    ears.unlinkAll(folder);
    expect(ears.query.ids(folder).hasLink().exists()).toBe(false);
  });

  it('refuse a circle where the relation is a tree, a weight where it has none, and an end that is not there', () => {
    const [a, b, c] = [ears.create('Folder'), ears.create('Folder'), ears.create('Folder')];
    ears.link(a, 'has', b);
    ears.link(b, 'has', c);
    expect(codeOf(() => ears.link(c, 'has', a))).toBeDefined();
    expect(codeOf(() => ears.link(a, 'has', c, { weight: 2 } as never))).toBeDefined();
    expect(codeOf(() => ears.link(a, 'has', missing))).toBeDefined();
    expect(codeOf(() => ears.unlinkAll(missing))).toBe('ENTITY_NOT_FOUND');
    expect(codeOf(() => ears.unlink(missing, 'has', a))).toBe('ENTITY_NOT_FOUND');
    expect(ears.query.ids(a).descendants('has').ids()).toEqual([b, c]);
  });
});

it('hands out ids of rows to come, all different, and later ones after', () => {
  at.time = Date.UTC(2026, 11, 26);
  const ids = Array.from({ length: 200 }, () => ears.newId('Note'));
  expect(new Set(ids).size).toBe(200);
  at.time += 1;
  expect(ears.newId('Note') > ids[0]!).toBe(true);
});

it('takes any field of an entity that declares none', () => {
  const id = ears.create('Loose', { any: { thing: [1, 'a'] } });
  ears.update(id, { other: true });
  expect(ears.get(id)).toMatchObject({ any: { thing: [1, 'a'] }, other: true });
  expect(ears.catalog().types.find(({ name }) => name === 'Loose')).toEqual({
    name: 'Loose',
    count: 1,
    trashed: 0,
    fields: ['createdAt', 'updatedAt', 'any', 'other'],
  });
});
