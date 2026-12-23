import { describe, it } from 'vitest';
import { expectTypeOf } from 'vitest';
import type { QueryBuilder } from '@apackdev/sdk/ears';
import { newId, query, type PackSchema, type PackShapes } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { Thread } from '../src/features/threads/entities.ts';
import type { Note } from '../src/features/notes/entities.ts';

// ─── EntityId<E> phantom brand ─────────────────────────────────────────

describe('Branded EntityId — phantom type parameter', () => {
  it('EntityId defaults to EntityId<string>', () => {
    expectTypeOf<IdOf>().toEqualTypeOf<IdOf<string>>();
  });

  it('EntityId<"Action"> is assignable to EntityId<string>', () => {
    expectTypeOf<IdOf<'Action'>>().toMatchTypeOf<IdOf>();
  });

  it('EntityId retains template literal pattern', () => {
    expectTypeOf<'act-123'>().toMatchTypeOf<IdOf>();
  });

  it('EntityId<"Action"> is distinct from EntityId<"Thread">', () => {
    expectTypeOf<IdOf<'Action'>>().not.toEqualTypeOf<IdOf<'Thread'>>();
  });

  it("a plain id is accepted where a tagged one is expected; another entity's id is not", () => {
    const openNote = (id: IdOf<'Note'>) => id;
    const plain = 'note-1' as IdOf;
    openNote(plain);
    // @ts-expect-error a Thread id where a Note id is expected
    openNote('thread-1' as IdOf<'Thread'>);
    // @ts-expect-error a raw string isn't an id
    openNote('note-1' as string);
  });

  it('tagged id collections accept plain ids in membership checks', () => {
    const noteIds: IdOf<'Note'>[] = [];
    const plain = 'note-1' as IdOf;
    noteIds.includes(plain);
    new Set(noteIds).has(plain);
    new Map(noteIds.map((id) => [id, 1])).get(plain);
  });
});

// ─── newId overloads ────────────────────────────────────────────

describe('Branded EntityId — newId overloads', () => {
  it('newId(Entity.Action) returns EntityId<"Action">', () => {
    expectTypeOf(newId('Action')).toEqualTypeOf<IdOf<'Action'>>();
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
    // @ts-expect-error not an entity this pack or its dependencies declare
    newId('SomeUnregistered');
  });
});

// ─── the row with an id ────────────────────────────────────────────────

describe('Branded EntityId — the row with an id', () => {
  it("pickOne() on a branded id returns that entity's shape", () => {
    const row = (id: IdOf<'Action'>) => query.ids(id).pickOne();
    expectTypeOf(row).returns.toEqualTypeOf<PackShapes['Action'] | undefined>();
  });

  it('an unbranded id is typed by ofType, which checks the entity rather than asserting its shape', () => {
    const row = (id: IdOf) => query.ids(id).ofType('Thread').pickOne();
    expectTypeOf(row).returns.toEqualTypeOf<Thread | undefined>();
  });
});

// ─── branded id flows through QueryBuilder ─────────────────────────────

describe('Branded EntityId — integration with QueryBuilder', () => {
  it('query(Entity.Action) ids are tagged with Action', () => {
    type Result = ReturnType<QueryBuilder<'Action', PackSchema>['ids']>;
    expectTypeOf<Result>().toEqualTypeOf<IdOf<'Action'>[]>();
  });

  it('an id from a query types the next lookup without an explicit shape', () => {
    // Type-level only: never called, since the EARS runtime isn't initialized here
    const check = () => {
      const first = query('Note').first();
      if (first) expectTypeOf(query.ids(first).pickOne()).toEqualTypeOf<Note | undefined>();
      const row = query('Note').pickAll()[0];
      if (row) expectTypeOf(row.id).toEqualTypeOf<IdOf<'Note'>>();
      const picked = query('Note').pickOne(['title']);
      if (picked) expectTypeOf(picked.id).toEqualTypeOf<IdOf<'Note'>>();
    };
    expectTypeOf(check).toBeFunction();
  });

  it('newId returns branded id compatible with query input', () => {
    type CreatedId = ReturnType<typeof newId<'Action'>>;
    expectTypeOf<CreatedId>().toMatchTypeOf<IdOf>();
  });
});
