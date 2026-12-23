// Compile-time checks, run by `vue-tsc` (npm run typecheck:pack). Exact type equality fails when a
// row's type regresses to `any` or loses its declared field types.
import { describe, expectTypeOf, it } from 'vitest';
import type { BaseEntity, ShapeOf } from '@apackdev/sdk/ears';
import type { SdkEntityShapes, ActionEntity, FlowEntity, NodeBase } from '@apackdev/sdk';
import type { PackShapes } from '#generated/ears.ts';
import type { Message, Thread } from '../src/features/threads/entities.ts';

describe('PackShapes', () => {
  it('maps each entity to its row, a numbered one with its short code', () => {
    expectTypeOf<PackShapes['Thread']>().toEqualTypeOf<Thread>();
    expectTypeOf<Thread['shortCode']>().toEqualTypeOf<`THR-${number}`>();
    expectTypeOf<PackShapes['Message']>().toEqualTypeOf<Message>();
  });

  it("includes the SDK's shapes, and no relation, which is no entity", () => {
    expectTypeOf<PackShapes['Action']>().toEqualTypeOf<ActionEntity>();
    expectTypeOf<PackShapes['Flow']>().toEqualTypeOf<FlowEntity>();
    expectTypeOf<PackShapes>().not.toHaveProperty('Relation');
    expectTypeOf<SdkEntityShapes>().not.toHaveProperty('Relation');
  });

  it("reads Node rows as the SDK's NodeBase, whatever steps the pack adds", () => {
    expectTypeOf<PackShapes['Node']>().toEqualTypeOf<NodeBase>();
  });

  it('has no key for an undeclared entity', () => {
    // @ts-expect-error no feature declares it
    expectTypeOf<PackShapes['SomeFutureEntity']>().toBeNever();
  });
});

describe('the fields of a row', () => {
  it('types declared fields exactly, with the base entity fields', () => {
    expectTypeOf<PackShapes['Action']['actionFn']>().toEqualTypeOf<string>();
    expectTypeOf<Thread['topic']>().toEqualTypeOf<string>();
    expectTypeOf<Thread['pinned']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<PackShapes['Flow']['flowType']>().toEqualTypeOf<'workflow' | 'integration'>();
    expectTypeOf<Message['sender']>().toEqualTypeOf<'user' | 'assistant' | 'system' | 'marker'>();
    expectTypeOf<PackShapes['Action']['createdAt']>().toEqualTypeOf<number>();
  });

  it('rejects a field the shape does not declare', () => {
    // @ts-expect-error Action has no such field
    expectTypeOf<PackShapes['Action']['notAField']>().toBeUnknown();
  });

  it('reads an undeclared entity as base fields plus unknown values, never any', () => {
    expectTypeOf<ShapeOf<PackShapes, 'SomeFutureEntity'>>().toEqualTypeOf<BaseEntity & Record<string, unknown>>();
    expectTypeOf<ShapeOf<PackShapes, 'SomeFutureEntity'>['anything']>().toBeUnknown();
  });
});
