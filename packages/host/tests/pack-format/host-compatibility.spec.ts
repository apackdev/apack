import { expect, it } from 'vitest';
import { isHostCompatible } from '../../src/pack-format/index.ts';

it.each<[string | undefined, string, boolean]>([
  [undefined, '0.4.0', true],
  ['>=0.4.0', '0.4.0', true],
  // A beta runs what asks for the release it is a beta of
  ['>=0.4.0', '0.4.0-beta.2', true],
  ['>=0.5.0', '0.4.9', false],
  ['not-a-range', '0.4.0', false],
])('a pack for %s and an app at %s: %s', (range, version, isCompatible) => {
  expect(isHostCompatible(range, version)).toBe(isCompatible);
});
