// _shortCodeTypes: a short code's entity type, from the row rules holding each type's prefix
import { expect, it } from 'vitest';
import { _shortCodeTypes } from '../../src/framework/data-declaration.ts';

const typeOf = _shortCodeTypes([
  ['Thread', { shortCode: 'THR' }],
  ['Note', { shortCode: 'NTE' }],
  ['Message', {}],
]);

it("answers the type that numbers a code's prefix", () => {
  expect([typeOf('THR-41'), typeOf('NTE-1')]).toEqual(['Thread', 'Note']);
});

it("answers nothing for a code that isn't <prefix>-<n>, or whose prefix no type numbers with", () => {
  for (const code of ['THR', 'THR-', 'THR-0', 'THR-04', 'THR-4a', '-4', 'thr-4', 'XYZ-1', 'MSG-1', '']) {
    expect(typeOf(code), code).toBeUndefined();
  }
  expect(typeOf(41 as unknown as string)).toBeUndefined();
});
