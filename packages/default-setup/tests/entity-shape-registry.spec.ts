// Compile-time checks, run by `vue-tsc` (npm run typecheck:pack). Exact type equality fails when a
// row's type regresses to `any` or loses its declared field types.
import { describe, expectTypeOf, it } from 'vitest';
import type { BaseEntity, ShapeOf } from '@apackdev/sdk/ears';
import type { SdkEntityShapes } from '@apackdev/sdk';
import type { PackShapes } from '#generated/ears.ts';
import type { Script } from '#features/scripts/entities.ts';
import type { Message, Thread } from '#features/threads/entities.ts';

describe('PackShapes', () => {
  it('maps each entity to its row, a numbered one with its short code', () => {
    expectTypeOf<PackShapes['Thread']>().toEqualTypeOf<Thread>();
    expectTypeOf<Thread['shortCode']>().toEqualTypeOf<`THR-${number}`>();
    expectTypeOf<PackShapes['Message']>().toEqualTypeOf<Message>();
    expectTypeOf<PackShapes['Script']>().toEqualTypeOf<Script>();
  });

  it("includes the SDK's shapes, and no relation, which is no entity", () => {
    expectTypeOf<PackShapes['Document']>().toEqualTypeOf<SdkEntityShapes['Document']>();
    expectTypeOf<PackShapes>().not.toHaveProperty('Relation');
    expectTypeOf<SdkEntityShapes>().not.toHaveProperty('Relation');
  });

  it('has no key for an undeclared entity', () => {
    // @ts-expect-error no feature declares it
    expectTypeOf<PackShapes['SomeFutureEntity']>().toBeNever();
  });
});

describe('the fields of a row', () => {
  it('types declared fields exactly, with the base entity fields', () => {
    expectTypeOf<PackShapes['Script']['code']>().toEqualTypeOf<string>();
    expectTypeOf<Thread['topic']>().toEqualTypeOf<string>();
    expectTypeOf<Thread['pinned']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<PackShapes['Script']['kind']>().toEqualTypeOf<'action' | 'prompt'>();
    expectTypeOf<Message['sender']>().toEqualTypeOf<'user' | 'assistant' | 'system' | 'marker'>();
    expectTypeOf<PackShapes['Script']['createdAt']>().toEqualTypeOf<number>();
  });

  it('rejects a field the shape does not declare', () => {
    // @ts-expect-error Script has no such field
    expectTypeOf<PackShapes['Script']['notAField']>().toBeUnknown();
  });

  it('reads an undeclared entity as base fields plus unknown values, never any', () => {
    expectTypeOf<ShapeOf<PackShapes, 'SomeFutureEntity'>>().toEqualTypeOf<BaseEntity & Record<string, unknown>>();
    expectTypeOf<ShapeOf<PackShapes, 'SomeFutureEntity'>['anything']>().toBeUnknown();
  });
});
