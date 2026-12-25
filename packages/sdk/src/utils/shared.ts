import { isError } from './is-error.ts';

function isSuppressedError(value: unknown): value is Error & { error: unknown; suppressed: unknown } {
  return isError(value) && value.name === 'SuppressedError' && 'error' in value && 'suppressed' in value;
}

function collectSuppressedChain(value: unknown, out: unknown[], visited: Set<unknown>): void {
  if (!isSuppressedError(value)) {
    out.push(value);
    return;
  }
  if (visited.has(value)) return;
  visited.add(value);
  // `suppressed` always happened before `error`; in-order traversal flattens both nested `using`
  // blocks and multi-disposer `DisposableStack` trees into chronological order.
  collectSuppressedChain(value.suppressed, out, visited);
  collectSuppressedChain(value.error, out, visited);
}

/**
 * A thrown value's message: an Error's own, anything else as text.
 * Unwraps `SuppressedError` trees (from `using` / `DisposableStack`) into chronological order so
 * the primary failure is preserved ahead of any disposal failures instead of returning V8's generic text.
 */
export function errorMessage(error: unknown): string {
  if (isSuppressedError(error)) {
    const chain: unknown[] = [];
    collectSuppressedChain(error, chain, new Set());
    if (chain.length === 0) return error.message;
    const [primary, ...cleanup] = chain.map((item) => (isError(item) ? item.message : String(item)));
    return cleanup.length > 0 ? `${primary} (cleanup also failed: ${cleanup.join('; ')})` : primary!;
  }
  return isError(error) ? error.message : String(error);
}

/** Whether `object` has `key` itself, not by inheritance: a key such as `__proto__` read as data */
export function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** A non-null object that isn't an array */
export const isPlainObject = (val: unknown): val is Record<string, unknown> =>
  typeof val === 'object' && val !== null && !Array.isArray(val);

/** Whether two JSON values are equal, objects key by key whatever their order */
export function isEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => isEqual(item, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => hasOwn(b, key) && isEqual(a[key], b[key]));
}

/**
 * `over` on `base`: plain objects merge key by key, an undefined value keeps the base's, anything else replaces it.
 * Only own keys are read and the result is built from entries, so a key such as `__proto__` stays data: it can't
 * reach an inherited object, or set the result's prototype.
 */
export function deepMerge<T>(base: T, over: unknown): T {
  if (over === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(over)) return over as T;
  const merged = Object.entries(over).map(([key, value]) => [key, deepMerge(ownValue(base, key), value)]);
  return Object.fromEntries([...Object.entries(base), ...merged]) as T;
}

/** `object[key]` when `object` has `key` itself, never an inherited value */
function ownValue(object: Record<string, unknown>, key: string): unknown {
  return hasOwn(object, key) ? object[key] : undefined;
}

export function toDisplayName(str: string): string {
  return str.replace(/-/g, ' ');
}

/** A name as a person reads it, where nobody gave it one: `maxTokens` is `Max tokens` */
export function inWords(name: string): string {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
