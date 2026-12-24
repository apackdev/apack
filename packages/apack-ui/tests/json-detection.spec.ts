import { expect, it } from 'vitest';
import { jsonOf } from '../src/utils/internal/json-detection.ts';

it('finds the JSON a value is or holds, and none in what only looks like it', () => {
  const list = [1, 2];
  expect(jsonOf(list)).toBe(list);
  expect(jsonOf({ a: 1 })).toEqual({ a: 1 });
  expect(jsonOf('  [1, 2]')).toEqual([1, 2]);
  expect(jsonOf('{"a": 1}')).toEqual({ a: 1 });

  for (const other of ['{ not json', 'words', '12', '"text"', 12, true, null, undefined, new Date()]) expect(jsonOf(other)).toBeUndefined();
});
