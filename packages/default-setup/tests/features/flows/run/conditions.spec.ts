import { COMPARISONS } from '@apackdev/sdk/define';
import { describe, expect, it } from 'vitest';
import type { Comparison } from '#features/flows/model/comparisons.ts';
import type { FlowData } from '#features/flows/model/paths.ts';
import { compare, holds, isMatch } from '#features/flows/run/conditions.ts';

const data = (event: unknown): FlowData => ({ event, steps: {}, last: undefined, flow: { id: 'f', label: 'F' } });

describe('comparing two values', () => {
  it.each<[unknown, Comparison, unknown, boolean]>([
    ['open', 'equals', 'open', true],
    ['open', 'equals', 'Open', false],
    [5, 'equals', '5', true],
    [true, 'equals', 'true', true],
    [0, 'equals', '', false],
    [undefined, 'equals', '', false],
    [undefined, 'equals', null, true],
    [{ a: [1] }, 'equals', { a: [1] }, true],
    ['open', 'not-equals', 'closed', true],
    [undefined, 'not-equals', 'closed', true],
    [10, 'greater', '9', true],
    ['10', 'greater', '9', true],
    ['5', 'at-least', '5.0', true],
    [5, 'at-most', 4, false],
    ['2026-02-01', 'greater', '2026-01-31', true],
    ['b', 'less', 'c', true],
    ['abc', 'greater', 3, false],
    ['abc', 'at-most', 3, false],
    [undefined, 'less', 3, false],
    ['containsErrors', 'contains', 'Err', true],
    [['a', 'bc'], 'contains', 'b', false],
    [['a', 5], 'contains', '5', true],
    [undefined, 'contains', 'undefined', false],
    [undefined, 'not-contains', 'x', true],
    ['report.md', 'ends-with', '.md', true],
    ['report.md', 'starts-with', 'rep', true],
    [null, 'starts-with', 'nu', false],
    ['feat: x', 'matches', '^(feat|fix):', true],
    ['', 'empty', undefined, true],
    [[], 'empty', undefined, true],
    [{}, 'empty', undefined, true],
    [0, 'empty', undefined, false],
    [false, 'not-empty', undefined, true],
    [null, 'missing', undefined, true],
    ['', 'missing', undefined, false],
  ])('%j %s %j is %s', (actual, op, expected, answer) => expect(compare(op, actual, expected)).toBe(answer));

  it('knows every comparison there is', () => {
    for (const op of COMPARISONS) expect(typeof compare(op, 'a', 'b')).toBe('boolean');
  });

  it('says what is wrong with a pattern rather than answering for it', () => {
    expect(() => compare('matches', 'a', '(')).toThrow(`"(" isn't a valid regular expression`);
  });

  it('gives up on a pattern that would hold up the app', () => {
    // Tried to its end, this takes longer than anyone lives
    expect(() => isMatch(`${'a'.repeat(100)}!`, '(a+)+$', 50)).toThrow('The pattern "(a+)+$" takes too long to match on this text');
  });
});

describe('a condition', () => {
  const at = (path: string, op: Comparison, value?: unknown) => ({ path, op, value });

  it('holds when all of it does, or any of it', () => {
    const both = [at('$.event.n', 'greater', 1), at('$.event.who', 'equals', '$.event.owner')];
    expect(holds({ all: both }, data({ n: 2, who: 'a', owner: 'a' }))).toBe(true);
    expect(holds({ all: both }, data({ n: 2, who: 'a', owner: 'b' }))).toBe(false);
    expect(holds({ any: both }, data({ n: 0, who: 'a', owner: 'a' }))).toBe(true);
    expect(holds({ any: both }, data({ n: 0, who: 'a', owner: 'b' }))).toBe(false);
  });

  it('takes a value for what it is, whatever signs or names are in it', () => {
    // Both were read as something else when a condition was one text: `>=` inside a value, `contains` inside a name
    expect(holds({ all: [at('$.event.x', 'equals', 'a>=b')] }, data({ x: 'a>=b' }))).toBe(true);
    expect(holds({ all: [at('$.event.x', 'equals', 'a>=b')] }, data({ x: 'b' }))).toBe(false);
    expect(holds({ all: [at('$.event.containsErrors', 'equals', true)] }, data({ containsErrors: true }))).toBe(true);
    expect(holds({ all: [at('$.event.containsErrors', 'equals', true)] }, data({ containsErrors: false }))).toBe(false);
  });

  it('does not hold while it says nothing', () => {
    for (const nothing of [{ all: [] }, { any: [] }, { all: [at('', 'empty')] }, { any: [at('title', 'equals', 'title')] }]) {
      expect(holds(nothing, data({}))).toBe(false);
    }
  });
});
