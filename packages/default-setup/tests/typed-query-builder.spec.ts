import { describe, it } from 'vitest';
import { expectTypeOf } from 'vitest';
import type { QueryBuilder, ShapeOf, UntypedSchema } from '@apackdev/sdk/ears';
import { query, type EntityName, type PackSchema, type PackShapes } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

/** A query builder over this pack's names: its entity shapes and names, and its relation kinds */
type PackQuery<E extends string> = QueryBuilder<E, PackSchema>;

// ─── query entry points ────────────────────────────────────────────────────

describe('Typed QueryBuilder — query entry points', () => {
  it("query.of('Script') returns QueryBuilder<'Script'>", () => {
    expectTypeOf(query.of('Script')).toEqualTypeOf<PackQuery<'Script'>>();
  });

  it("query.of('Thread') returns QueryBuilder<'Thread'>", () => {
    expectTypeOf(query.of('Thread')).toEqualTypeOf<PackQuery<'Thread'>>();
  });

  it('query.allEntities() returns PackQuery<string>', () => {
    expectTypeOf(query.allEntities()).toEqualTypeOf<PackQuery<string>>();
  });

  it('query.ids(idArray) of plain ids returns an untyped QueryBuilder', () => {
    const ids = ['act-1', 'act-2'] as IdOf[];
    expectTypeOf(query.ids(ids)).toEqualTypeOf<PackQuery<string>>();
  });

  // What each entry point takes: query.of a type (a declared name, or one known only at runtime), query.ofTypes several,
  // query.ids ids, typed by the entity an id is tagged with. An id where a type is meant, or a type that may be absent,
  // is refused, and so is a type where an id is.
  it('types each entry point by what it starts from', () => {
    type QB<E extends string> = PackQuery<E>;
    // Type-level only: never called
    const check = (
      pageId: IdOf<'Document'>,
      plainId: IdOf,
      pageIds: IdOf<'Document'>[],
      runtimeName: string,
      maybeName: string | undefined,
      anyEntity: EntityName,
    ) => {
      expectTypeOf(query.of('Document')).toEqualTypeOf<QB<'Document'>>();
      expectTypeOf(query.ids(pageId)).toEqualTypeOf<QB<'Document'>>();
      expectTypeOf(query.ids(pageIds)).toEqualTypeOf<QB<'Document'>>();
      expectTypeOf(query.ids(plainId)).toEqualTypeOf<QB<string>>();
      expectTypeOf(query.of(runtimeName)).toEqualTypeOf<QB<string>>();
      expectTypeOf(query.ofTypes(['Document', 'Flow'])).toEqualTypeOf<QB<'Document' | 'Flow'>>();
      expectTypeOf(query.of(anyEntity)).toEqualTypeOf<QB<EntityName>>();
      const byName = <E extends EntityName>(entityType: E) => query.of(entityType);
      expectTypeOf(byName<'Document'>).returns.toEqualTypeOf<QB<'Document'>>();
      const byId = <E extends string>(id: IdOf<E>) => query.ids(id);
      expectTypeOf(byId<'Document'>).returns.toEqualTypeOf<QB<'Document'>>();
      // @ts-expect-error not a declared entity name
      query.of('Documnet');
      // @ts-expect-error not a declared entity name, in a list
      query.ofTypes(['Document', 'Documnet']);
      // @ts-expect-error an id is not an entity type: it starts from query.ids
      query.of(pageId);
      // @ts-expect-error an id literal is not an entity type either
      query.of('Document-abc123');
      // @ts-expect-error a type that may be absent: query.allEntities() is every entity, asked for by name
      query.of(maybeName);
      // @ts-expect-error an entity type is not an id
      query.ids('Document');
    };
    expectTypeOf(check).toBeFunction();
  });
});

// ─── ofType() narrows ──────────────────────────────────────────────────

// Asserted via an instantiation expression (`typeof b.ofType<'Thread'>`) rather
// than a conditional type: `Q extends { ofType(t: T): infer R }` instantiates
// the generic at its CONSTRAINT and infers PackQuery<string>, so it silently
// passed whatever ofType actually returned. Purely type-level, so the declared
// consts need no runtime value.
declare const untypedBuilder: PackQuery<string>;
declare const threadBuilder: PackQuery<'Thread'>;
declare const scriptBuilder: PackQuery<'Script'>;

describe('Typed QueryBuilder — ofType() narrows', () => {
  it('ofType() narrows untyped builder to specific entity', () => {
    expectTypeOf<ReturnType<typeof untypedBuilder.ofType<'Thread'>>>().toEqualTypeOf<PackQuery<'Thread'>>();
  });

  it('ofType() narrows from one entity to a different entity', () => {
    expectTypeOf<ReturnType<typeof scriptBuilder.ofType<'Thread'>>>().toEqualTypeOf<PackQuery<'Thread'>>();
  });
});

// ─── fluent chaining preserves type ────────────────────────────────────

describe('Typed QueryBuilder — fluent chaining preserves type', () => {
  it('where() preserves entity type', () => {
    type Result = ReturnType<PackQuery<'Script'>['where']>;
    expectTypeOf<Result>().toEqualTypeOf<PackQuery<'Script'>>();
  });

  it('orderBy() preserves entity type', () => {
    type Result = ReturnType<PackQuery<'Thread'>['orderBy']>;
    expectTypeOf<Result>().toEqualTypeOf<PackQuery<'Thread'>>();
  });

  it('limit() preserves entity type', () => {
    type Result = ReturnType<PackQuery<'Flow'>['limit']>;
    expectTypeOf<Result>().toEqualTypeOf<PackQuery<'Flow'>>();
  });

  it('filter() preserves entity type', () => {
    type Result = ReturnType<PackQuery<'Thread'>['filter']>;
    expectTypeOf<Result>().toEqualTypeOf<PackQuery<'Thread'>>();
  });

  it('hasLink() and hasNoLink() preserve entity type', () => {
    expectTypeOf<ReturnType<PackQuery<'Message'>['hasLink']>>().toEqualTypeOf<PackQuery<'Message'>>();
    expectTypeOf<ReturnType<PackQuery<'Message'>['hasNoLink']>>().toEqualTypeOf<PackQuery<'Message'>>();
  });

  // out and in walk to the entities at a link's far end (hasLink and hasNoLink filter in place),
  // so the result holds the TARGET type, not the type being queried from.
  it('out() and in() narrow to the target entity type', () => {
    expectTypeOf<ReturnType<typeof threadBuilder.out<'Message'>>>().toEqualTypeOf<PackQuery<'Message'>>();
    expectTypeOf<ReturnType<typeof threadBuilder.in<'Message'>>>().toEqualTypeOf<PackQuery<'Message'>>();
  });
});

// ─── groupBy returns typed ids per value ───────────────────────────────

describe('Typed QueryBuilder — groupBy returns typed ids', () => {
  it("groupBy returns the ids by the field's value, and by null for the rows without it", () => {
    // Type-level only: never called
    const check = () => {
      expectTypeOf(query.of('Script').groupBy('kind')).toEqualTypeOf<Map<'action' | 'prompt' | null, IdOf<'Script'>[]>>();
      // @ts-expect-error not a field of Script
      query.of('Script').groupBy('knid');
    };
    expectTypeOf(check).toBeFunction();
  });
});

// ─── terminal methods ──────────────────────────────────────────────────

describe('Typed QueryBuilder — terminal methods', () => {
  it('ids() returns ids tagged with the entity type', () => {
    type Result = ReturnType<PackQuery<'Script'>['ids']>;
    expectTypeOf<Result>().toEqualTypeOf<IdOf<'Script'>[]>();
  });

  it('count() returns number', () => {
    type Result = ReturnType<PackQuery<'Thread'>['count']>;
    expectTypeOf<Result>().toBeNumber();
  });

  it('exists() returns boolean', () => {
    type Result = ReturnType<PackQuery<'Flow'>['exists']>;
    expectTypeOf<Result>().toBeBoolean();
  });

  it("first() returns the entity's row | null", () => {
    const first = () => scriptBuilder.first();
    expectTypeOf(first).returns.toEqualTypeOf<ShapeOf<PackShapes, 'Script'> | null>();
  });

  it('ids() of an untyped builder stay plain', () => {
    type Result = ReturnType<PackQuery<string>['ids']>;
    expectTypeOf<Result>().toEqualTypeOf<IdOf[]>();
  });
});

// ─── default type parameter ────────────────────────────────────────────

describe('Typed QueryBuilder — default type parameter', () => {
  it('QueryBuilder without type args is an untyped string builder', () => {
    expectTypeOf<QueryBuilder>().toEqualTypeOf<QueryBuilder<string, UntypedSchema>>();
  });

  it('untyped builder methods still return QueryBuilder<string>', () => {
    type Result = ReturnType<QueryBuilder['where']>;
    expectTypeOf<Result>().toEqualTypeOf<QueryBuilder<string>>();
  });
});
