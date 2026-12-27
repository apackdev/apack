/**
 * Type-safety verification tests for SDK delegates.
 *
 * These tests validate that recovered generic type parameters on SDK delegate
 * functions actually infer types correctly. They use vitest's expectTypeOf()
 * for compile-time type assertions — if a generic regresses to `any`, these
 * tests will fail at typecheck time (not just at runtime).
 *
 * Runtime assertions verify that generics flow through the delegate chain
 * correctly on the harness's in-memory engine.
 */
import { expectTypeOf, describe, it, expect, beforeEach } from 'vitest';
import { untypedCreate, type ShapeOf } from '@apackdev/sdk/ears';
import {
  query,
  get,
  getField,
  create,
  upsert,
  update,
  link,
  unlink,
  unlinkAll,
  newId,
  type PackSchema,
  type PackShapes,
} from '#generated/ears.ts';
import type { Thread, Message } from '#features/threads/entities.ts';
import { resetTestData } from '@apackdev/sdk/testing';
import { createLogger, type Logger } from '@apackdev/sdk/events';
import { loadJSON, type ApplyResult } from '@apackdev/sdk/utils';
import type { IdOf } from '@apackdev/sdk/define';

/** What every script needs beside its label */
const script = {
  kind: 'action' as const,
  category: 'Mine',
  params: { type: 'object' as const, properties: {} },
  code: 'return 1',
};

// ─── Compile-time type assertions ──────────────────────────────────────
// Checked by `vue-tsc` (npm run typecheck:pack). Each assertion pins the exact type with
// toEqualTypeOf (or an expected error): `not.toBeAny()`, toHaveProperty and toMatchTypeOf are too
// weak — `unknown`, a wrong shape or an over-wide union all pass them.

describe('Type inference — EARS runtime', () => {
  it('create() returns an id of the type it was given', () => {
    expectTypeOf(untypedCreate<'Script'>).returns.toEqualTypeOf<IdOf<'Script'>>();
  });

  it('newId() brands the id with a declared entity type', () => {
    expectTypeOf(newId('Script')).toEqualTypeOf<IdOf<'Script'>>();
  });
});

describe('Type inference — typed EARS helpers', () => {
  const scriptId = 'Script-1' as IdOf<'Script'>;

  it('the row with a branded id reads the declared shape', () => {
    expectTypeOf(() => query.ids(scriptId).first()!.code).returns.toEqualTypeOf<string>();
  });

  it('a query by type, and by a field, reads the declared shape', () => {
    // Wrapped in functions: only their types are checked
    expectTypeOf(() => query.of('Flow').all()[0].label).returns.toEqualTypeOf<string>();
    expectTypeOf(() => query.of('Thread').where('status', 'active').all()[0].topic).returns.toEqualTypeOf<string>();
    const check = () => {
      // @ts-expect-error not a field of Thread
      query.of('Thread').where('statsu', 'active').all();
      // @ts-expect-error a field's value is checked as where checks it
      query.of('Thread').where('topic', 42).all();
      // @ts-expect-error and so is what it is compared with
      query.of('Thread').where('topic', { in: [42] });
    };
    expectTypeOf(check).toBeFunction();
  });

  it("create may leave out the short code a shape numbers, which reads back as its type's", () => {
    const written = get(create('Script', { ...script, label: 'test' }))!;
    expectTypeOf(written.shortCode).toEqualTypeOf<`SCR-${number}`>();
    expect(written.shortCode).toMatch(/^SCR-\d+$/);
    // Type-level only: the engine refuses these rows at runtime too
    const check = () => {
      create('Script', { ...script, label: 'test', shortCode: 'SCR-40' });
      // @ts-expect-error a short code is its type's, SCR-<n>
      create('Script', { ...script, label: 'test', shortCode: 'X-1' });
      // @ts-expect-error a field the shape requires, and doesn't number, is still required
      create('Script', { ...script });
      // @ts-expect-error not a field of Script
      create('Script', { ...script, label: 'test', notAField: 1 });
    };
    expectTypeOf(check).toBeFunction();
  });

  it("a numbered entity's code is typed by its prefix, a pack's and the SDK's alike", () => {
    expectTypeOf<Thread['shortCode']>().toEqualTypeOf<`THR-${number}`>();
    expectTypeOf<PackShapes['Document']['shortCode']>().toEqualTypeOf<`DOC-${number}`>();
    expectTypeOf<Message>().not.toHaveProperty('shortCode');
    const check = () => {
      create('Thread', { topic: 't', instructions: '', status: 'Open', timestamp: 0, shortCode: 'THR-40' });
      // @ts-expect-error a thread's code is THR-<n>
      create('Thread', { topic: 't', instructions: '', status: 'Open', timestamp: 0, shortCode: 'DOC-40' });
    };
    expectTypeOf(check).toBeFunction();
  });

  it('creates a row with every field its shape requires, and its identity in the same object', () => {
    // Type-level only: never called
    const check = (givenId: IdOf<'Script'>) => {
      create('Script', { ...script, label: 'a' });
      create('Script', { id: givenId, createdAt: 1, ...script, label: 'a', category: 'c' });
      upsert('Script', { id: givenId, ...script, label: 'a' });
      // @ts-expect-error code is required
      create('Script', { label: 'a', kind: 'action', category: 'c', params: script.params });
      // @ts-expect-error a row is required where the shape requires fields
      create('Script');
      // @ts-expect-error not a field of Script
      create('Script', { ...script, label: 'a', labl: 'x' });
      // @ts-expect-error the type argument is the row's entity type; a row never carries its own
      create('Script', { ...script, label: 'a', entityType: 'Script' });
      // @ts-expect-error upsert may create, so it is held to the same row
      upsert('Script', { id: givenId, label: 'a' });
      // @ts-expect-error upsert's row always names the id it is written under
      upsert('Script', { ...script, label: 'a' });
    };
    expectTypeOf(check).toBeFunction();
  });

  it('names only declared relation kinds, in a link and in a read or walk over links', () => {
    // Type-level only: never called
    const check = (pageId: IdOf<'Document'>, otherId: IdOf, fromData: string) => {
      link(pageId, 'duplicates', otherId);
      unlink(pageId, 'duplicates', otherId);
      query.ids(pageId).out('has_block', 'Block');
      expectTypeOf(query.ids(pageId).outEdges(['duplicates', 'has_block'])[0].relKind).toEqualTypeOf<'duplicates' | 'has_block'>();
      // @ts-expect-error not a declared relation kind
      link(pageId, 'duplicate', otherId);
      // @ts-expect-error in taking one away too
      unlink(pageId, 'duplicate', otherId);
      // @ts-expect-error and all of a kind
      unlinkAll(pageId, 'duplicate');
      // @ts-expect-error in a walk too
      query.ids(pageId).out('has_blok');
      // @ts-expect-error and in a filter
      query.of('Document').hasLink({ relKinds: ['duplicate'] });
      // @ts-expect-error and in its opposite
      query.of('Document').hasNoLink({ relKinds: ['duplicate'] });
      // @ts-expect-error and in the walks over any number of links
      query.ids(pageId).descendants('has_blok');
      // @ts-expect-error up a tree too
      query.ids(pageId).ancestors('has_blok');
      // @ts-expect-error and in a read of links
      query.ids(pageId).inEdges('duplicate');
      // @ts-expect-error a direction is out, in or both
      query.of('Document').hasLink({ relKinds: ['duplicates'], dir: 'up' });
      link(pageId, 'has_page', otherId, { weight: 2 });
      // @ts-expect-error a weight is a weighted kind's
      link(pageId, 'duplicates', otherId, { weight: 2 });
      expectTypeOf<PackSchema['weightedKinds']>().toEqualTypeOf<'has_page'>();
      expectTypeOf(query.ids(pageId).in('has_block', 'Message').ids()).toEqualTypeOf<IdOf<'Message'>[]>();
      expectTypeOf(query.ids(pageId).descendants('has_page', 'Document', { depth: 2 }).ids()).toEqualTypeOf<IdOf<'Document'>[]>();
      // @ts-expect-error a kind that arrives as data may be none of them
      link(pageId, fromData, otherId);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('update names only declared fields, checks their values, and takes an options argument', () => {
    // Type-level only: never called, since no entity has this id
    const check = () => {
      update(scriptId, { label: 'renamed' }, { touch: false });
      update(scriptId, { label: 'renamed', description: null });
      // @ts-expect-error wrong type for a declared field
      update(scriptId, { label: 42 });
      // @ts-expect-error not a field of Script
      update(scriptId, { labl: 'renamed' });
      // @ts-expect-error nor one to clear
      update(scriptId, { labl: null });
      // @ts-expect-error a required field is replaced, never cleared
      update(scriptId, { label: null });
      // @ts-expect-error the data writes updatedAt
      update(scriptId, { updatedAt: 1 });
      // A plain id names no entity type, so its writes are unchecked
      update('Script-x' as IdOf, { anything: 1 });
    };
    expectTypeOf(check).toBeFunction();
  });

  it('a field picked by a branded id is typed by its shape, and may be absent with its row', () => {
    expectTypeOf(query.ids(scriptId).first(['code'])).toEqualTypeOf<({ id: IdOf<'Script'> } & Pick<PackShapes['Script'], 'code'>) | null>();
    expectTypeOf(getField(scriptId, 'code')).toEqualTypeOf<string | undefined>();
    // @ts-expect-error not a field of Script
    const check = () => getField(scriptId, 'notAField');
    expectTypeOf(check).toBeFunction();
  });

  it('all picks the requested fields', () => {
    expectTypeOf(query.of('Script').all(['label', 'code'])[0]).toEqualTypeOf<
      { id: IdOf<'Script'> } & Pick<PackShapes['Script'], 'label' | 'code'>
    >();
    // Type-level only: the database refuses it as it runs too
    // @ts-expect-error not a field of Script
    const check = () => query.of('Script').all(['notAField']);
    expectTypeOf(check).toBeFunction();
  });

  it('where takes an element that a declared list field contains', () => {
    // Type-level only
    const check = () => {
      query.of('Document').where('links', { contains: 'Document-x' });
      // @ts-expect-error an element isn't the list
      query.of('Document').where('links', 'Document-x');
      // @ts-expect-error an element is what the field's list holds
      query.of('Document').where('links', { contains: 42 });
    };
    expectTypeOf(check).toBeFunction();
  });
});

describe('Type inference — Logger and utilities', () => {
  it('createLogger returns Logger', () => {
    expectTypeOf(createLogger).returns.toEqualTypeOf<Logger>();
  });

  it('loadJSON<T> returns T | null', () => {
    type Config = { version: number; features: string[] };
    expectTypeOf(loadJSON<Config>).returns.toEqualTypeOf<Config | null>();
  });

  it('ApplyResult fields are numbers', () => {
    expectTypeOf<ApplyResult['created']>().toEqualTypeOf<number>();
  });
});

// ─── Runtime assertions ────────────────────────────────────────────────
// These verify that generics flow through the actual delegate chain at runtime.

describe('Generic flow — runtime verification', () => {
  beforeEach(() => resetTestData());

  it('get() and first() read the entity back typed by the id create() answers, with no shape to name', () => {
    const entity = get(create('Script', { ...script, label: 'TypedAction', category: 'test' }))!;
    expectTypeOf(entity.code).toEqualTypeOf<string>();

    const found = query.ids(entity.id).first();
    expectTypeOf(found).toEqualTypeOf<ShapeOf<PackShapes, 'Script'> | null>();
    expect(found).toEqual(entity);
    // An id with no type in it is narrowed by ofType, which checks the entity's type rather than asserting it
    const plain: IdOf = entity.id;
    expect(query.ids(plain).ofType('Script').first()?.label).toBe('TypedAction');
    expect(query.ids(plain).ofType('Flow').first()).toBeNull();
  });

  it('a query by type returns every row of it', () => {
    create('Script', { ...script, label: 'A1' });
    create('Script', { ...script, label: 'A2' });

    const all = query.of('Script').all();
    expect(all).toHaveLength(2);
    expect(all[0].label).toBeDefined();
    expect(all[0].code).toBeDefined();
  });

  it('a query by a field returns the declared shape', () => {
    create('Script', { ...script, label: 'CatA', category: 'alpha' });
    create('Script', { ...script, label: 'CatB', category: 'beta' });

    const results = query.of('Script').where('category', 'alpha').all();
    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('CatA');
    expect(results[0].category).toBe('alpha');
  });

  it('a query answers ids, a count and whether there is any', () => {
    create('Script', { ...script, label: 'Chain' });

    const ids = query.of('Script').ids();
    expect(Array.isArray(ids)).toBe(true);
    expect(ids.length).toBe(1);

    const count = query.of('Script').count();
    expect(typeof count).toBe('number');
    expect(count).toBe(1);

    const exists = query.of('Script').exists();
    expect(typeof exists).toBe('boolean');
    expect(exists).toBe(true);
  });

  it('untypedCreate() writes the entity whose id it answers, and refuses as it runs what the types would', () => {
    const id = untypedCreate('Script', { ...script, label: 'Untyped' });

    expect(id).toMatch(/^Script-/);
    expect(query.ids(id).first(['label'])).toMatchObject({ label: 'Untyped' });
    expect(() => untypedCreate('Script', { ...script, label: 'Other', status: 'active' })).toThrow('status');
    expect(query.of('Script').ids()).toEqual([id]);
  });

  it('loadJSON<T> preserves generic type', () => {
    type Config = { items: string[] };
    const result = loadJSON<Config>('/nonexistent/path.json');
    expect(result).toBeNull();
  });

  it('createLogger returns Logger with callable methods', () => {
    const logger = createLogger('type-test');
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
    expect(typeof logger.debug).toBe('function');
  });
});
