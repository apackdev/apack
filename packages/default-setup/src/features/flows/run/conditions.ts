// Whether a branch is taken: what a person built from a value, a comparison and what it is compared with.
import { runInNewContext } from 'node:vm';
import type { FlowComparison, FlowCondition } from '@apackdev/sdk/define';
import { isEqual } from '@apackdev/sdk/utils/pure';
import type { Comparison } from '../model/comparisons.ts';
import { readPath, type FlowData } from '../model/paths.ts';
import { pathIn, resolveValue } from '../model/values.ts';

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
      return isScalar(actual) && isScalar(expected) && isMatch(String(actual), String(expected));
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

/** How long a pattern may be tried, in ms. The app does nothing else meanwhile */
const PATTERN_TIME = 1000;

/**
 * Whether a pattern is found in a text. One that takes too long is an error: `(a+)+$` takes twice as long with each letter
 * of a text that it nearly fits, and the text may come from anywhere
 */
export function isMatch(text: string, pattern: string, time = PATTERN_TIME): boolean {
  let tried: RegExp;
  try {
    tried = new RegExp(pattern);
  } catch {
    throw new Error(`"${pattern}" is not a pattern (a regular expression)`);
  }
  try {
    // oxlint-disable-next-line apack/clock -- it holds this thread, so nothing else here can end it
    return runInNewContext('pattern.test(text)', { pattern: tried, text }, { timeout: time }) as boolean;
  } catch {
    throw new Error(`The pattern "${pattern}" takes too long to try on this text`);
  }
}

function isEmpty(value: unknown): boolean {
  if (isNothing(value)) return true;
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0;
  return typeof value === 'object' && Object.keys(value).length === 0;
}
