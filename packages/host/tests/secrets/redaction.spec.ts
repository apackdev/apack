// What the app tells redaction of the key values it has used, which redaction never gets to see
import { expect, it } from 'vitest';
import { registerSecretValue, secretRedaction } from '../../src/secrets/redaction.ts';

it('says how long the values are, each length once and the longest first, and which piece of a text is one', () => {
  for (const value of ['', 'a'.repeat(20), 'b'.repeat(40), 'c'.repeat(20)]) registerSecretValue(value);
  expect(secretRedaction.lengths()).toEqual([40, 20]);

  const text = `key ${'b'.repeat(40)}`;
  expect(secretRedaction.matchesSecret(text, 4, 44)).toBe(true);
  expect(secretRedaction.matchesSecret(text, 3, 43)).toBe(false);
});
