// What a file holds, checked piece by piece. Each check is told the way to what it looks at, `triggers[0].steps[2].id`, and
// throws with it when something else is there.
import { isPlainObject } from '@apackdev/sdk/utils/pure';

type Check<T> = (value: unknown, at: string) => T;

const wrong = (value: unknown, at: string, wanted: string): Error =>
  new Error(value === undefined ? `${at} is missing` : `${at} should be ${wanted}`);

export const textAt: Check<string> = (value, at) => {
  if (typeof value !== 'string') throw wrong(value, at, 'text');
  return value;
};

/** What something is called, or known by */
export const nameAt: Check<string> = (value, at) => {
  const name = textAt(value, at);
  if (name.trim() === '') throw new Error(`${at} is empty`);
  return name;
};

/** Whether an id is that of something a pack ships, `<pack>/<id>`, rather than of a row */
export const isShippedId = (id: string): boolean => /^[^/\s]+\/[^/\s]+$/.test(id);

/** The id of a row of a type, or of something a pack ships */
export const idAt =
  (type: string): Check<string> =>
  (value, at) => {
    const id = nameAt(value, at);
    if (!isShippedId(id) && !(id.startsWith(`${type}-`) && id.length > type.length + 1)) {
      throw new Error(`${at} should be "${type}-…", or "<pack>/<name>" for one that comes with a pack`);
    }
    return id;
  };

export const numberAt: Check<number> = (value, at) => {
  if (typeof value !== 'number') throw wrong(value, at, 'a number');
  return value;
};

export const objectAt: Check<Record<string, unknown>> = (value, at) => {
  if (!isPlainObject(value)) throw wrong(value, at, 'an object');
  return value;
};

export function listAt<T>(value: unknown, at: string, check: Check<T>): T[] {
  if (!Array.isArray(value)) throw wrong(value, at, 'a list');
  return value.map((item, index) => check(item, `${at}[${index}]`));
}

export const oneOf =
  <T extends string>(choices: readonly T[]): Check<T> =>
  (value, at) => {
    if (!choices.includes(value as T)) throw wrong(value, at, choices.length === 1 ? `"${choices[0]}"` : `one of ${choices.join(', ')}`);
    return value as T;
  };

/** The fields of an object that may be absent, those that are there. Anything else it holds is left behind */
export function optionalAt<T extends object>(
  holder: Readonly<Record<string, unknown>>,
  at: string,
  fields: { [Name in keyof T & string]-?: Check<Exclude<T[Name], undefined>> },
): Partial<T> {
  const found = Object.entries<Check<unknown>>(fields).flatMap(([name, check]) =>
    holder[name] === undefined ? [] : [[name, check(holder[name], at === '' ? name : `${at}.${name}`)]],
  );
  return Object.fromEntries(found) as Partial<T>;
}

/** The objects a file holds: one by itself, or a list of them */
export function objectsIn(text: string): Array<Record<string, unknown>> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  const items = Array.isArray(value) ? value : [value];
  if (items.length === 0) throw new Error('The list is empty');
  return items.map((item, index) => objectAt(item, items.length === 1 ? 'The file' : `Item ${index + 1}`));
}

/** What a file of something called `label` is named, without its ending: `Greet a new thread` is `greet-a-new-thread` */
export const fileNameOf = (label: string): string =>
  label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, 60)
    .replace(/^-|-$/g, '') || 'untitled';
