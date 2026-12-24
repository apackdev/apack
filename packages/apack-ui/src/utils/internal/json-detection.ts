/** The array or the object that a value is, or that a text of JSON holds; undefined for anything else */
export function jsonOf(value: unknown): object | undefined {
  if (typeof value === 'object') return value === null || value instanceof Date ? undefined : value;
  if (typeof value !== 'string' || !/^\s*[[{]/.test(value)) return undefined;
  try {
    return JSON.parse(value) as object;
  } catch {
    return undefined;
  }
}

export const isJsonLike = (value: unknown): boolean => jsonOf(value) !== undefined;
