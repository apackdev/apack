// Vue hands components proxies, and a proxy can't leave the window. What a component sends, a command's arguments or a
// setting, leaves as plain data.
import { toRaw } from 'vue';

/** A copy of `value` with no proxy in it. Lists and plain objects are copied; anything else is the same one */
export function plainData<T>(value: T, copies = new Map<object, unknown>()): T {
  if (value === null || typeof value !== 'object') return value;
  const raw: object = toRaw(value);
  const known = copies.get(raw);
  if (known) return known as T;
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    copies.set(raw, list);
    for (const item of value) list.push(plainData(item, copies));
    return list as T;
  }
  const prototype = Object.getPrototypeOf(raw) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return raw as T;
  const copy = {};
  copies.set(raw, copy);
  for (const [key, item] of Object.entries(value)) {
    // Defined rather than assigned, so `__proto__` is a key like any other
    Object.defineProperty(copy, key, { value: plainData(item, copies), configurable: true, enumerable: true, writable: true });
  }
  return copy as T;
}
