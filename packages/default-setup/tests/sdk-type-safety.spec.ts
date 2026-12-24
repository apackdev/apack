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
import { untypedCreate, type QueryBuilder, type ShapeOf, type WriteBuilder } from '@apackdev/sdk/ears';
import { query, create, upsert, newId, write, type PackSchema, type PackShapes } from '#generated/ears.ts';
import type { Thread, Message } from '#features/threads/entities.ts';
import { resetTestData } from '@apackdev/sdk/testing';
import { createLogger, type Logger } from '@apackdev/sdk/logger';
import { loadJSON, detectChanges, toIdentifierSet, type ApplyResult, type DiffResult, type ChangeBlock } from '@apackdev/sdk/utils';
import { breadcrumb, breadcrumbWithParams, breadcrumbList, contextMenuFn, type ContextMenuItem } from '@apackdev/sdk/fe';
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
  it('create() returns a WriteBuilder of the type it was given', () => {
    expectTypeOf(untypedCreate<'Script'>).returns.toEqualTypeOf<WriteBuilder<'Script'>>();
  });

  it('newId() brands the id with a declared entity type', () => {
    expectTypeOf(newId('Script')).toEqualTypeOf<IdOf<'Script'>>();
  });

  it('QueryBuilder.map() is generic over its return type', () => {
    const builder = {} as QueryBuilder;
    expectTypeOf(() => builder.map((id) => String(id))).returns.toEqualTypeOf<string[]>();
  });

  it('WriteBuilder fluent methods return WriteBuilder', () => {
    const builder = {} as WriteBuilder;
    expectTypeOf(builder.set).returns.toEqualTypeOf<WriteBuilder>();
    expectTypeOf(builder.setMany).returns.toEqualTypeOf<WriteBuilder>();
    expectTypeOf(builder.link).returns.toEqualTypeOf<WriteBuilder>();
  });
});

describe('Type inference — typed EARS helpers', () => {
  const scriptId = 'Script-1' as IdOf<'Script'>;

  it('the row with a branded id reads the declared shape', () => {
    expectTypeOf(() => query.ids(scriptId).pickOne()!.code).returns.toEqualTypeOf<string>();
  });

  it('a query by type, and by a field, reads the declared shape', () => {
    // Wrapped in functions: only their types are checked
    expectTypeOf(() => query('Flow').pickAll()[0].label).returns.toEqualTypeOf<string>();
    expectTypeOf(() => query('Thread').where('status', 'active').pickAll()[0].topic).returns.toEqualTypeOf<string>();
    const check = () => {
      // @ts-expect-error not a field of Thread
      query('Thread').where('statsu', 'active').pickAll();
      // @ts-expect-error a field's value is checked as where checks it
      query('Thread').where('topic', 42).pickAll();
    };
    expectTypeOf(check).toBeFunction();
  });

  it("create may leave out the short code a shape numbers, which reads back as its type's", () => {
    const written = create('Script', { ...script, label: 'test' }).row();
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
      write(pageId).link('relates_to', otherId).unlink('relates_to', otherId);
      query.ids(pageId).out('contains', 'Message');
      expectTypeOf(query.ids(pageId).outEdges(['relates_to', 'contains'])[0].kind).toEqualTypeOf<'relates_to' | 'contains'>();
      // @ts-expect-error not a declared relation kind
      write(pageId).link('relates_t', otherId);
      // @ts-expect-error in a walk too
      query.ids(pageId).out('contians');
      // @ts-expect-error and in a filter
      query('Document').linkedTo('relates_t', otherId);
      // @ts-expect-error and in the graph walks
      query.ids(pageId).both('contians');
      // @ts-expect-error a path's kinds too
      query.ids(pageId).pathTo(otherId, 'relates_t');
      // @ts-expect-error and a count of edges
      query.ids(pageId).degrees('relates_t');
      // @ts-expect-error a direction is out, in or both
      query.ids(pageId).pathTo(otherId, 'relates_to', { direction: 'up' });
      // @ts-expect-error a rank's kinds too
      query('Document').rank('relates_t');
      // @ts-expect-error and the weak components'
      query('Document').weakComponents('relates_t');
      // @ts-expect-error a rank's seeds are ids
      query('Document').rank('relates_to', { seeds: [42] });
      // A seed may carry a weight, and a rank may leave weights out
      query('Document').rank('relates_to', { seeds: [pageId, { id: pageId, weight: 2 }], weights: false });
      write(pageId).link('has_page', otherId, { weight: 2 });
      // @ts-expect-error a weight is a weighted kind's
      write(pageId).link('relates_to', otherId, { weight: 2 });
      expectTypeOf<PackSchema['weightedKinds']>().toEqualTypeOf<'has_page'>();
      // @ts-expect-error a rank index is one a pack declares, and this pack declares none
      query('Document').ranked('pageRank');
      expectTypeOf<PackSchema['rankIndexes']>().toEqualTypeOf<never>();
      expectTypeOf(
        query('Document')
          .rank('relates_to', { seeds: [pageId] })
          .ids(),
      ).toEqualTypeOf<IdOf<'Document'>[]>();
      expectTypeOf(query('Document').weakComponents('relates_to')).toEqualTypeOf<IdOf<'Document'>[][]>();
      // @ts-expect-error and the strong components'
      query('Document').strongComponents('relates_t');
      expectTypeOf(query('Document').strongComponents('relates_to')).toEqualTypeOf<IdOf<'Document'>[][]>();
      // @ts-expect-error and the communities'
      query('Document').communities('relates_t');
      expectTypeOf(query('Document').communities('relates_to', { resolution: 0.5 })).toEqualTypeOf<IdOf<'Document'>[][]>();
      // @ts-expect-error a topological order's kinds too
      query('Document').topological('relates_t');
      expectTypeOf(query('Document').topological('relates_to').ids()).toEqualTypeOf<IdOf<'Document'>[]>();
      // @ts-expect-error a similar's kinds too
      query('Document').similar(pageId, 'relates_t');
      expectTypeOf(query('Document').similar(pageId, 'relates_to').ids()).toEqualTypeOf<IdOf<'Document'>[]>();
      expectTypeOf(query.ids(pageId).both('contains', 'Message').ids()).toEqualTypeOf<IdOf<'Message'>[]>();
      expectTypeOf(query.ids(pageId).descendants('contains', 'Document', { depth: 2 }).ids()).toEqualTypeOf<IdOf<'Document'>[]>();
      expectTypeOf(query.ids(pageId).degrees('relates_to')).toEqualTypeOf<Map<IdOf<'Document'>, number>>();
      // @ts-expect-error a kind that arrives as data may be none of them
      write(pageId).link(fromData, otherId);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('names only declared roles, in a role write and a query by role', () => {
    // Type-level only: never called
    const check = (threadId: IdOf<'Thread'>, fromData: string) => {
      write(threadId).grant('assistant_birth').revoke('assistant_birth');
      query.all().withRole('assistant_birth');
      // @ts-expect-error not a declared role
      write(threadId).grant('assistant_brth');
      // @ts-expect-error in a query by role too
      query.all().withRole('pinned');
      // @ts-expect-error a role that arrives as data may be none of them
      write(threadId).grantExclusive(fromData, []);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('write names only declared fields, checks their values, and takes an options argument', () => {
    // Type-level only: never called, since no entity has this id
    const check = () => {
      write(scriptId, { touch: false }).setMany({ label: 'renamed' });
      write(scriptId).set('label', 'renamed').delete('description');
      // @ts-expect-error wrong type for a declared field
      write(scriptId).setMany({ label: 42 });
      // @ts-expect-error not a field of Script
      write(scriptId).setMany({ labl: 'renamed' });
      // @ts-expect-error not a field of Script
      write(scriptId).set('labl', 'renamed');
      // @ts-expect-error not a field of Script
      write(scriptId).delete('labl');
      // @ts-expect-error a required field is replaced with set, never removed
      write(scriptId).delete('label');
      // @ts-expect-error the engine writes updatedAt
      write(scriptId).set('updatedAt', 1);
      // A plain id names no entity type, so its writes are unchecked
      write('Script-x' as IdOf).set('anything', 1);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('a field picked by a branded id is typed by its shape, and none answers undefined', () => {
    expectTypeOf(query.ids(scriptId).pickOne(['code'])?.code).toEqualTypeOf<string | undefined>();
  });

  it('pick picks the requested fields', () => {
    expectTypeOf(query('Script').pick(['label', 'code'])[0]).toEqualTypeOf<
      { id: IdOf<'Script'> } & Pick<PackShapes['Script'], 'label' | 'code'>
    >();
    // @ts-expect-error not a field of Script
    query('Script').pick(['notAField']);
  });

  it('where takes an element of a declared list field', () => {
    // Type-level only
    const check = () => query('Document').where('links', 'Document-x');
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

  it('detectChanges<T> returns DiffResult<T>', () => {
    type Item = { name: string; slug: string };
    expectTypeOf<ReturnType<typeof detectChanges<Item>>>().toEqualTypeOf<DiffResult<Item>>();
  });

  it('toIdentifierSet<T> returns Set<string>', () => {
    type Tag = { name: string; slug: string };
    expectTypeOf(toIdentifierSet<Tag>).returns.toEqualTypeOf<Set<string>>();
  });

  it('ChangeBlock<T> is generic', () => {
    type Step = { name: string };
    expectTypeOf<ChangeBlock<Step>['removed']>().toEqualTypeOf<Array<Step | string> | undefined>();
  });

  it('ApplyResult fields are numbers', () => {
    expectTypeOf<ApplyResult['created']>().toEqualTypeOf<number>();
  });
});

describe('Type inference — FE delegate generics', () => {
  it('breadcrumb helpers return typed configs', () => {
    type Crumb = { label: string; target: string; info?: unknown };
    expectTypeOf(breadcrumb).returns.toEqualTypeOf<{ breadcrumb: { label: string; target: string; default: boolean } }>();
    expectTypeOf(breadcrumbWithParams<{ selectedId: string }>).returns.toEqualTypeOf<{
      readonly breadcrumb: (ctx: { selectedId: string }) => { label: string; target: string };
    }>();
    expectTypeOf(breadcrumbList<{ items: string[] }>).returns.toEqualTypeOf<{
      readonly breadcrumb: (ctx: { items: string[] }) => Crumb[];
    }>();
    expectTypeOf(contextMenuFn<{ selectedAction: string }>).returns.toEqualTypeOf<{
      readonly contextMenu: (ctx: { selectedAction: string }) => ContextMenuItem[];
    }>();
  });
});

// ─── Runtime assertions ────────────────────────────────────────────────
// These verify that generics flow through the actual delegate chain at runtime.

describe('Generic flow — runtime verification', () => {
  beforeEach(() => resetTestData());

  it("create's row() and pickOne() read the entity back typed by its id, with no shape to name", () => {
    const entity = create('Script', { ...script, label: 'TypedAction', category: 'test' }).row();
    expectTypeOf(entity.code).toEqualTypeOf<string>();

    const found = query.ids(entity.id).pickOne();
    expectTypeOf(found).toEqualTypeOf<ShapeOf<PackShapes, 'Script'> | undefined>();
    expect(found).toEqual(entity);
    // An id with no type in it is narrowed by ofType, which checks the entity's type rather than asserting it
    const plain: IdOf = entity.id;
    expect(query.ids(plain).ofType('Script').pickOne()?.label).toBe('TypedAction');
    expect(query.ids(plain).ofType('Flow').pickOne()).toBeUndefined();
  });

  it('a query by type returns every row of it', () => {
    create('Script', { ...script, label: 'A1' });
    create('Script', { ...script, label: 'A2' });

    const all = query('Script').pickAll();
    expect(all).toHaveLength(2);
    expect(all[0].label).toBeDefined();
    expect(all[0].code).toBeDefined();
  });

  it('a query by a field returns the declared shape', () => {
    create('Script', { ...script, label: 'CatA', category: 'alpha' });
    create('Script', { ...script, label: 'CatB', category: 'beta' });

    const results = query('Script').where('category', 'alpha').pickAll();
    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('CatA');
    expect(results[0].category).toBe('alpha');
  });

  it('query() fluent chain produces typed results', () => {
    create('Script', { ...script, label: 'Chain' });

    const ids = query('Script').ids();
    expect(Array.isArray(ids)).toBe(true);
    expect(ids.length).toBe(1);

    const count = query('Script').count();
    expect(typeof count).toBe('number');
    expect(count).toBe(1);

    const exists = query('Script').exists();
    expect(typeof exists).toBe('boolean');
    expect(exists).toBe(true);
  });

  it('query().map() returns correctly typed array', () => {
    // The row map() then walks
    create('Script', { ...script, label: 'MapTest' });

    const labels = query('Script').map((entityId) => `prefix-${entityId}`);
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('prefix-Script-');
  });

  it('create() fluent chain writes the entity it created', () => {
    const id = untypedCreate('Script', { ...script, label: 'TxChain', status: 'active' }).id();

    expect(id).toMatch(/^Script-/);
    const label = query.ids(id).pickOne(['label'] as const);
    expect(label).toMatchObject({ label: 'TxChain' });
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
