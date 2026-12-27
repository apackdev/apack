import { describe, it } from 'vitest';
import { expectTypeOf } from 'vitest';
import type { QueryBuilder, ShapeOf } from '@apackdev/sdk/ears';
import { get, newId, query, type PackSchema, type PackShapes } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

// ─── EntityId<E> phantom brand ─────────────────────────────────────────

describe('Branded EntityId — phantom type parameter', () => {
  it('EntityId defaults to EntityId<string>', () => {
    expectTypeOf<IdOf>().toEqualTypeOf<IdOf<string>>();
  });

  it('EntityId<"Script"> is assignable to EntityId<string>', () => {
    expectTypeOf<IdOf<'Script'>>().toMatchTypeOf<IdOf>();
  });

  it('EntityId retains template literal pattern', () => {
    expectTypeOf<'act-123'>().toMatchTypeOf<IdOf>();
  });

  it('EntityId<"Script"> is distinct from EntityId<"Thread">', () => {
    expectTypeOf<IdOf<'Script'>>().not.toEqualTypeOf<IdOf<'Thread'>>();
  });

  it("a plain id is accepted where a tagged one is expected; another entity's id is not", () => {
    const openPage = (id: IdOf<'Document'>) => id;
    const plain = 'page-1' as IdOf;
    openPage(plain);
    // @ts-expect-error a Thread id where a Document id is expected
    openPage('thread-1' as IdOf<'Thread'>);
    // @ts-expect-error a raw string isn't an id
    openPage('page-1' as string);
  });

  it('tagged id collections accept plain ids in membership checks', () => {
    const pageIds: IdOf<'Document'>[] = [];
    const plain = 'page-1' as IdOf;
    pageIds.includes(plain);
    new Set(pageIds).has(plain);
    new Map(pageIds.map((id) => [id, 1])).get(plain);
  });
});

// ─── newId overloads ────────────────────────────────────────────

describe('Branded EntityId — newId overloads', () => {
  it('newId(Entity.Script) returns EntityId<"Script">', () => {
    expectTypeOf(newId('Script')).toEqualTypeOf<IdOf<'Script'>>();
  });

  it('newId(Entity.Thread) returns EntityId<"Thread">', () => {
    expectTypeOf(newId('Thread')).toEqualTypeOf<IdOf<'Thread'>>();
  });

  it('newId(Entity.Flow) returns EntityId<"Flow">', () => {
    expectTypeOf(newId('Flow')).toEqualTypeOf<IdOf<'Flow'>>();
  });

  it('newId with an entity name only known at runtime returns EntityId<string>', () => {
    const entityType: string = 'SomeUnregistered';
    expectTypeOf(newId(entityType)).toEqualTypeOf<IdOf>();
  });

  it('newId rejects a literal entity name the pack does not declare', () => {
    // @ts-expect-error not an entity this pack declares
    newId('SomeUnregistered');
  });
});

// ─── the row with an id ────────────────────────────────────────────────

describe('Branded EntityId — the row with an id', () => {
  it("get() and first() on a branded id return that entity's shape", () => {
    const row = (id: IdOf<'Script'>) => query.ids(id).first();
    expectTypeOf(row).returns.toEqualTypeOf<ShapeOf<PackShapes, 'Script'> | null>();
    const got = (id: IdOf<'Script'>) => get(id);
    expectTypeOf(got).returns.toEqualTypeOf<ShapeOf<PackShapes, 'Script'> | null>();
  });

  it('an unbranded id is typed by ofType, which checks the entity rather than asserting its shape', () => {
    const row = (id: IdOf) => query.ids(id).ofType('Thread').first();
    expectTypeOf(row).returns.toEqualTypeOf<ShapeOf<PackShapes, 'Thread'> | null>();
  });
});

// ─── branded id flows through QueryBuilder ─────────────────────────────

describe('Branded EntityId — integration with QueryBuilder', () => {
  it('ids of a query of Script are tagged with Script', () => {
    type Result = ReturnType<QueryBuilder<'Script', PackSchema>['ids']>;
    expectTypeOf<Result>().toEqualTypeOf<IdOf<'Script'>[]>();
  });

  it('an id from a query types the next lookup without an explicit shape', () => {
    // Type-level only: never called, since the EARS runtime isn't initialized here
    const check = () => {
      const [first] = query.of('Document').limit(1).ids();
      if (first) expectTypeOf(query.ids(first).first()).toEqualTypeOf<ShapeOf<PackShapes, 'Document'> | null>();
      const row = query.of('Document').all()[0];
      if (row) expectTypeOf(row.id).toEqualTypeOf<IdOf<'Document'>>();
      const picked = query.of('Document').first(['title']);
      if (picked) expectTypeOf(picked.id).toEqualTypeOf<IdOf<'Document'>>();
    };
    expectTypeOf(check).toBeFunction();
  });

  it('newId returns branded id compatible with query input', () => {
    type CreatedId = ReturnType<typeof newId<'Script'>>;
    expectTypeOf<CreatedId>().toMatchTypeOf<IdOf>();
  });
});
