// The operations that code calls without holding any data act on what this process bound, and with none bound they throw
// and say how to bind some
import { afterEach, describe, expect, it } from 'vitest';
import { _openTestDatabase } from '../../src/testing/index.ts';
import * as operations from '../../src/ears/index.ts';
import {
  _bindEars,
  afterCommit,
  boundEars,
  packEars,
  untypedCreate,
  untypedQuery,
  type EARS,
  type UntypedSchema,
} from '../../src/ears/index.ts';

const withNotes = () => _openTestDatabase({ entityTypes: ['Note'], rowRules: { Note: { fields: { title: { type: 'string' } } } } }).ears;

afterEach(() => {
  _bindEars(undefined);
});

describe('with no data bound', () => {
  it('every operation throws and says how to bind some', () => {
    const id = 'Note-1' as EARS.EntityId;
    const typed = packEars<UntypedSchema & { shapes: { Note: { title: string } }; names: 'Note' }>();
    const uses: Record<string, () => unknown> = {
      'query.of': () => untypedQuery.of('Note'),
      'query.ofTypes': () => untypedQuery.ofTypes(['Note']),
      'query.ids': () => untypedQuery.ids(id),
      'query.allEntities': () => untypedQuery.allEntities(),
      get: () => operations.untypedGet(id),
      getField: () => operations.untypedGetField(id, 'title'),
      create: () => untypedCreate('Note'),
      upsert: () => operations.untypedUpsert('Note', { id }),
      update: () => operations.untypedUpdate(id, {}),
      trash: () => operations.trash(id),
      restore: () => operations.restore(id),
      destroy: () => operations.destroy(id),
      link: () => operations.untypedLink(id, 'has', id),
      unlink: () => operations.untypedUnlink(id, 'has', id),
      unlinkAll: () => operations.untypedUnlinkAll(id),
      transact: () => operations.transact(() => 1),
      savepoint: () => operations.savepoint(() => 1),
      catalog: () => operations.catalog(),
      "a pack's": () => typed.query.of('Note'),
      boundEars: () => boundEars(),
    };
    for (const [name, use] of Object.entries(uses)) expect(use, name).toThrow('No data is bound');
  });

  it('waits for no commit: there is none to come', () => {
    let ran = false;
    afterCommit(() => void (ran = true));
    expect(ran).toBe(true);
  });
});

describe('_bindEars', () => {
  it('points the operations at the data it is given, and answers what that replaced', () => {
    const [first, second] = [withNotes(), withNotes()];
    expect(_bindEars(first)).toBeUndefined();
    const id = untypedCreate('Note', { title: 'first' });

    expect(_bindEars(second)).toBe(first);
    expect(untypedQuery.of('Note').ids()).toEqual([]);
    expect(boundEars()).toBe(second);

    _bindEars(first);
    expect(untypedQuery.of('Note').all(['title'])).toEqual([{ id, title: 'first' }]);
    expect(first.get(id)).toMatchObject({ title: 'first' });
  });
});
