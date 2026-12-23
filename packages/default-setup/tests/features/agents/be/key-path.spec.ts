// A value inside an object, by the names on the way to it.
import { describe, expect, it } from 'vitest';
import { valueAt, withValueAt } from '#features/agents/be/key-path.ts';

describe('a value inside an object', () => {
  const values = { model: 'one', sandbox: { network: true, roots: ['/a'] } };

  it.each([
    ['model', 'one'],
    ['sandbox.network', true],
    ['sandbox', values.sandbox],
    ['sandbox.none', undefined],
    ['model.length', undefined],
    ['sandbox.roots.0', undefined],
  ])('is read by its names: %s', (key, value) => expect(valueAt(values, key)).toEqual(value));

  it.each([
    ['model', { ...values, model: 1 }],
    ['sandbox.network', { ...values, sandbox: { ...values.sandbox, network: 1 } }],
    ['some.other', { ...values, some: { other: 1 } }],
    // What was no object gives way
    ['model.name', { ...values, model: { name: 1 } }],
  ])('is changed in a copy that keeps the rest: %s', (key, changed) => {
    expect(withValueAt(values, key, 1)).toEqual(changed);
    expect(values.model).toBe('one');
  });
});
