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

// ─── Compile-time type assertions ──────────────────────────────────────
// Checked by `vue-tsc` (npm run typecheck:pack). Each assertion pins the exact type with
// toEqualTypeOf (or an expected error): `not.toBeAny()`, toHaveProperty and toMatchTypeOf are too
// weak — `unknown`, a wrong shape or an over-wide union all pass them.

describe('Type inference — EARS runtime', () => {
  it('create() returns a WriteBuilder of the type it was given', () => {
    expectTypeOf(untypedCreate<'Action'>).returns.toEqualTypeOf<WriteBuilder<'Action'>>();
  });

  it('newId() brands the id with a declared entity type', () => {
    expectTypeOf(newId('Action')).toEqualTypeOf<IdOf<'Action'>>();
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
  const actionId = 'Action-1' as IdOf<'Action'>;

  it('the row with a branded id reads the declared shape', () => {
    expectTypeOf(() => query.ids(actionId).pickOne()!.actionFn).returns.toEqualTypeOf<string>();
  });

  it('a query by type, and by a field, reads the declared shape', () => {
    // Wrapped in functions: only their types are checked
    expectTypeOf(() => query('Prompt').pickAll()[0].templateFn).returns.toEqualTypeOf<string>();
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
    const action = create('Action', { label: 'test', input: {}, actionFn: 'fn()' }).row();
    expectTypeOf(action.shortCode).toEqualTypeOf<`ACT-${number}`>();
    expect(action.shortCode).toMatch(/^ACT-\d+$/);
    // Type-level only: the engine refuses these rows at runtime too
    const check = () => {
      create('Action', { label: 'test', input: {}, actionFn: 'fn()', shortCode: 'ACT-40' });
      // @ts-expect-error a short code is its type's, ACT-<n>
      create('Action', { label: 'test', input: {}, actionFn: 'fn()', shortCode: 'X-1' });
      // @ts-expect-error a field the shape requires, and doesn't number, is still required
      create('Action', { input: {}, actionFn: 'fn()' });
      // @ts-expect-error not a field of Action
      create('Action', { label: 'test', input: {}, actionFn: 'fn()', notAField: 1 });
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
    const check = (givenId: IdOf<'Action'>) => {
      create('Action', { label: 'a', input: {}, actionFn: 'fn()' });
      create('Action', { id: givenId, createdAt: 1, label: 'a', input: {}, actionFn: 'fn()', category: 'c' });
      upsert('Action', { id: givenId, label: 'a', input: {}, actionFn: 'fn()' });
      // @ts-expect-error actionFn is required
      create('Action', { label: 'a', input: {} });
      // @ts-expect-error a row is required where the shape requires fields
      create('Action');
      // @ts-expect-error not a field of Action
      create('Action', { label: 'a', input: {}, actionFn: 'fn()', labl: 'x' });
      // @ts-expect-error the type argument is the row's entity type; a row never carries its own
      create('Action', { label: 'a', input: {}, actionFn: 'fn()', entityType: 'Action' });
      // @ts-expect-error upsert may create, so it is held to the same row
      upsert('Action', { id: givenId, label: 'a' });
      // @ts-expect-error upsert's row always names the id it is written under
      upsert('Action', { label: 'a', input: {}, actionFn: 'fn()' });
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
    const check = (flowId: IdOf<'Flow'>, fromData: string) => {
      write(flowId).grant('root_flow').revoke('entry_event');
      query.all().withRole('assistant_birth');
      // @ts-expect-error not a declared role
      write(flowId).grant('root_flw');
      // @ts-expect-error in a query by role too
      query.all().withRole('pinned');
      // @ts-expect-error a role that arrives as data may be none of them
      write(flowId).grantExclusive(fromData, []);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('write names only declared fields, checks their values, and takes an options argument', () => {
    // Type-level only: never called, since no entity has this id
    const check = () => {
      write(actionId, { touch: false }).setMany({ label: 'renamed' });
      write(actionId).set('label', 'renamed').delete('description');
      // @ts-expect-error wrong type for a declared field
      write(actionId).setMany({ label: 42 });
      // @ts-expect-error not a field of Action
      write(actionId).setMany({ labl: 'renamed' });
      // @ts-expect-error not a field of Action
      write(actionId).set('labl', 'renamed');
      // @ts-expect-error not a field of Action
      write(actionId).delete('labl');
      // @ts-expect-error a required field is replaced with set, never removed
      write(actionId).delete('label');
      // @ts-expect-error the engine writes updatedAt
      write(actionId).set('updatedAt', 1);
      // A plain id names no entity type, so its writes are unchecked
      write('Action-x' as IdOf).set('anything', 1);
    };
    expectTypeOf(check).toBeFunction();
  });

  it('a field picked by a branded id is typed by its shape, and none answers undefined', () => {
    expectTypeOf(query.ids(actionId).pickOne(['actionFn'])?.actionFn).toEqualTypeOf<string | undefined>();
  });

  it('pick picks the requested fields', () => {
    expectTypeOf(query('Action').pick(['label', 'actionFn'])[0]).toEqualTypeOf<
      { id: IdOf<'Action'> } & Pick<PackShapes['Action'], 'label' | 'actionFn'>
    >();
    // @ts-expect-error not a field of Action
    query('Action').pick(['notAField']);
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
    type Action = { name: string };
    expectTypeOf<ChangeBlock<Action>['removed']>().toEqualTypeOf<Array<Action | string> | undefined>();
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
    const entity = create('Action', { input: {}, label: 'TypedAction', actionFn: 'fn()', category: 'test' }).row();
    expectTypeOf(entity.actionFn).toEqualTypeOf<string>();

    const found = query.ids(entity.id).pickOne();
    expectTypeOf(found).toEqualTypeOf<ShapeOf<PackShapes, 'Action'> | undefined>();
    expect(found).toEqual(entity);
    // An id with no type in it is narrowed by ofType, which checks the entity's type rather than asserting it
    const plain: IdOf = entity.id;
    expect(query.ids(plain).ofType('Action').pickOne()?.label).toBe('TypedAction');
    expect(query.ids(plain).ofType('Prompt').pickOne()).toBeUndefined();
  });

  it('a query by type returns every row of it', () => {
    create('Action', { input: {}, label: 'A1', actionFn: 'fn1()' });
    create('Action', { input: {}, label: 'A2', actionFn: 'fn2()' });

    const all = query('Action').pickAll();
    expect(all).toHaveLength(2);
    expect(all[0].label).toBeDefined();
    expect(all[0].actionFn).toBeDefined();
  });

  it('a query by a field returns the declared shape', () => {
    create('Action', { input: {}, label: 'CatA', actionFn: 'fn()', category: 'alpha' });
    create('Action', { input: {}, label: 'CatB', actionFn: 'fn()', category: 'beta' });

    const results = query('Action').where('category', 'alpha').pickAll();
    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('CatA');
    expect(results[0].category).toBe('alpha');
  });

  it('query() fluent chain produces typed results', () => {
    create('Action', { input: {}, label: 'Chain', actionFn: 'fn()' });

    const ids = query('Action' as any).ids();
    expect(Array.isArray(ids)).toBe(true);
    expect(ids.length).toBe(1);

    const count = query('Action' as any).count();
    expect(typeof count).toBe('number');
    expect(count).toBe(1);

    const exists = query('Action' as any).exists();
    expect(typeof exists).toBe('boolean');
    expect(exists).toBe(true);
  });

  it('query().map() returns correctly typed array', () => {
    // The row map() then walks
    create('Action', { input: {}, label: 'MapTest', actionFn: 'fn()' });

    const labels = query('Action' as any).map((entityId) => `prefix-${entityId}`);
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('prefix-Action-');
  });

  it('create() fluent chain writes the entity it created', () => {
    const id = untypedCreate('Action', { label: 'TxChain', input: {}, actionFn: 'return 1', status: 'active' }).id();

    expect(id).toMatch(/^Action-/);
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
