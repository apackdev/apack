import { choice, json, list, nullable, number, object, optional, paramsSchema, text } from '@apackdev/sdk/define';
import { expect, it } from 'vitest';
import { paramTypes, typeOf } from '#features/scripts/model/type-of.ts';

const takes = paramsSchema({
  how: choice({ options: ['fast', 'slow'], default: 'slow' }),
  icon: nullable(text()),
  more: optional(json<unknown>()),
  note: optional(text()),
  list: list(object({ n: number() })),
});

it('a value is of the type its schema says', () => {
  expect(typeOf(takes)).toBe(
    '{ "how": "fast" | "slow"; "icon": string | null; "more"?: any; "note"?: string; "list": Array<{ "n": number }> }',
  );
});

it('a param that may be left out is of its type or undefined, unless it has a default', () => {
  expect(paramTypes(takes)).toMatchObject({ how: { type: '"fast" | "slow"' }, note: { type: 'string | undefined' } });
});
