// Whether a branch is taken: what a person builds from a value, a comparison and what it is compared with.
import type { FlowComparison, FlowCondition } from '@apackdev/sdk/define';
import { isEqual } from '@apackdev/sdk/utils/pure';
import { readPath, type FlowData } from './paths.ts';
import { pathIn, resolveValue } from './values.ts';

export type Comparison = FlowComparison['op'];

/** What each comparison is called between the two values, and whether there is a second one */
export const COMPARISON_WORDS: Readonly<Record<Comparison, { label: string; alone?: true }>> = {
  'equals': { label: 'is' },
  'not-equals': { label: 'is not' },
  'greater': { label: 'is more than' },
  'less': { label: 'is less than' },
  'at-least': { label: 'is at least' },
  'at-most': { label: 'is at most' },
  'contains': { label: 'contains' },
  'not-contains': { label: 'does not contain' },
  'starts-with': { label: 'starts with' },
  'ends-with': { label: 'ends with' },
  'matches': { label: 'matches the pattern' },
  'empty': { label: 'is empty', alone: true },
  'not-empty': { label: 'is not empty', alone: true },
  'missing': { label: 'is missing', alone: true },
};

/** Longer patterns are refused: one can be written that takes the app minutes to try */
const LONGEST_PATTERN = 500;

/** Whether a condition holds. One that says nothing doesn't, so a branch still being written is never taken */
export function holds(condition: Exclude<FlowCondition, { code: string }>, data: FlowData): boolean {
  const passes = ({ path, op, value }: FlowComparison): boolean => {
    const keys = pathIn(path);
    return keys !== undefined && compare(op, readPath(data, keys), resolveValue(value, data));
  };
  return 'all' in condition ? condition.all.length > 0 && condition.all.every(passes) : condition.any.some(passes);
}

export function compare(op: Comparison, actual: unknown, expected: unknown): boolean {
  switch (op) {
    case 'equals':
      return isSame(actual, expected);
    case 'not-equals':
      return !isSame(actual, expected);
    case 'greater':
      return order(actual, expected) > 0;
    case 'less':
      return order(actual, expected) < 0;
    case 'at-least':
      return order(actual, expected) >= 0;
    case 'at-most':
      return order(actual, expected) <= 0;
    case 'contains':
      return contains(actual, expected);
    case 'not-contains':
      return !contains(actual, expected);
    case 'starts-with':
      return isScalar(actual) && isScalar(expected) && String(actual).startsWith(String(expected));
    case 'ends-with':
      return isScalar(actual) && isScalar(expected) && String(actual).endsWith(String(expected));
    case 'matches':
      return isScalar(actual) && isScalar(expected) && patternOf(String(expected)).test(String(actual));
    case 'empty':
      return isEmpty(actual);
    case 'not-empty':
      return !isEmpty(actual);
    case 'missing':
      return isNothing(actual);
  }
}

const isNothing = (value: unknown): value is null | undefined => value === null || value === undefined;
const isScalar = (value: unknown): value is string | number | boolean => ['string', 'number', 'boolean'].includes(typeof value);

/** The number a value is or says, so a `5` typed in a field is the 5 a step answered */
function asNumber(value: unknown): number | undefined {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
}

function isSame(a: unknown, b: unknown): boolean {
  if (isNothing(a) || isNothing(b)) return isNothing(a) && isNothing(b);
  if (typeof a === typeof b || !isScalar(a) || !isScalar(b)) return isEqual(a, b);
  // One of them was typed: a field holds text whatever it says
  const number = asNumber(a);
  return String(a) === String(b) || (number !== undefined && number === asNumber(b));
}

/**
 * Which of two comes first, as `sort` is told it: as numbers when both are, or else as text, which puts dates written
 * `2026-01-31` in order. `NaN`, which is neither more nor less, when they have no order.
 */
function order(a: unknown, b: unknown): number {
  const [first, second] = [asNumber(a), asNumber(b)];
  if (first !== undefined && second !== undefined) return first - second;
  if (typeof a !== 'string' || typeof b !== 'string') return Number.NaN;
  return a === b ? 0 : a < b ? -1 : 1;
}

function contains(holder: unknown, part: unknown): boolean {
  if (Array.isArray(holder)) return holder.some((item) => isSame(item, part));
  return isScalar(holder) && isScalar(part) && String(holder).includes(String(part));
}

function patternOf(pattern: string): RegExp {
  if (pattern.length > LONGEST_PATTERN)
    throw new Error(`A pattern may have ${LONGEST_PATTERN} characters, and this one has ${pattern.length}`);
  try {
    return new RegExp(pattern);
  } catch {
    throw new Error(`"${pattern}" is not a pattern (a regular expression)`);
  }
}

function isEmpty(value: unknown): boolean {
  if (isNothing(value)) return true;
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}
