// Where a step finds a value: `$.event.title`, `$.steps.ask.text`, `$.last`, `$.flow.id`.

/** What a running flow has for its steps to read, each by its name after `$.` */
export interface FlowData {
  /** What started the run */
  event: unknown;
  /** Results by step id */
  steps: Record<string, unknown>;
  /** The result of the step before */
  last: unknown;
  flow: { id: string; label: string };
}

export const ROOTS = ['event', 'steps', 'last', 'flow'] as const satisfies ReadonlyArray<keyof FlowData>;

/** The names on the way to a value, a root first: `$.event.tags[0]` is `['event', 'tags', 0]` */
export type PathKeys = [root: (typeof ROOTS)[number], ...rest: Array<string | number>];

// A name, a place in a list, or a name in quotes for one that holds a dot, a space or a bracket
const KEY = /\.([^\s.[\]{}"']+)|\[(\d+)\]|\["((?:[^"\\]|\\.)*)"\]/y;

/** What a path says, or nothing when the text isn't one */
export function parsePath(text: string): PathKeys | undefined {
  if (!text.startsWith('$.')) return undefined;
  const keys: Array<string | number> = [];
  KEY.lastIndex = 1;
  while (KEY.lastIndex < text.length) {
    const found = KEY.exec(text);
    if (!found) return undefined;
    const [, name, place, quoted] = found;
    keys.push(name ?? (place === undefined ? (JSON.parse(`"${quoted}"`) as string) : Number(place)));
  }
  const [root, ...rest] = keys;
  return ROOTS.includes(root as PathKeys[0]) ? [root as PathKeys[0], ...rest] : undefined;
}

/** A path as it is written: the opposite of `parsePath` */
export const formatPath = ([root, ...rest]: PathKeys): string =>
  `$.${root}${rest.map((key) => (typeof key === 'number' ? `[${key}]` : /^[^\s.[\]{}"']+$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`)).join('')}`;

/** The value at a path. Only what a value holds itself is found: `length` of a list is, `constructor` isn't */
export function readPath(data: FlowData, [root, ...rest]: PathKeys): unknown {
  let value: unknown = data[root];
  for (const key of rest) {
    if (value === null || value === undefined) return undefined;
    const holder = Object(value) as Record<string | number, unknown>;
    if (!Object.hasOwn(holder, key)) return undefined;
    value = holder[key];
  }
  return value;
}
