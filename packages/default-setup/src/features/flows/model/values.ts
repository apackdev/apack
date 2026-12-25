// What a step is given: values as they were typed, where any text may name a path instead of saying the value itself.
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { parsePath, readPath, type FlowData, type PathKeys } from './paths.ts';

/** A path written inside a text: `Hello {{ $.event.name }}` */
const SLOT = /\{\{\s*(\$\.[^{}]+?)\s*\}\}/g;

/** The path a value is, when it is nothing else: `$.last.text`, or `{{ $.last.text }}` */
export function pathIn(value: unknown): PathKeys | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  const [slot] = text.matchAll(SLOT);
  return parsePath(slot?.[0] === text ? slot[1]! : text);
}

/** A value with each text in it, wherever it is, put as `change` says */
function mapTexts(value: unknown, change: (text: string) => unknown): unknown {
  if (typeof value === 'string') return change(value);
  if (Array.isArray(value)) return value.map((item) => mapTexts(item, change));
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapTexts(item, change)]));
}

/** What a value is once its paths are read. A path by itself is the value it leads to; one in a longer text is written into it */
export const resolveValue = (value: unknown, data: FlowData): unknown =>
  mapTexts(value, (text) => {
    const path = pathIn(text);
    return path ? readPath(data, path) : text.replaceAll(SLOT, (slot, inside: string) => writtenAt(inside, data) ?? slot);
  });

function writtenAt(path: string, data: FlowData): string | undefined {
  const keys = parsePath(path);
  return keys && asText(readPath(data, keys));
}

/** A value as a text holds it: nothing for nothing, and JSON for what has parts */
export function asText(value: unknown): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
}

/**
 * A value on one line, to be known by at a glance: what a list or an object holds, without its brackets. Each path in it is
 * the name it ends on, as in `Hello {title}`
 */
export function inShort(value: unknown): string {
  const named = (path: string) => `{${parsePath(path)?.at(-1) ?? path}}`;
  const words = (part: unknown) => {
    const short = mapTexts(part, (text) =>
      isMeantAsPath(text.trim()) ? named(text.trim()) : text.replaceAll(SLOT, (_slot, path: string) => named(path)),
    );
    return asText(short).replace(/\s+/g, ' ').trim();
  };
  if (Array.isArray(value)) return value.map(words).join(', ');
  if (isPlainObject(value)) {
    return Object.entries(value)
      .map(([name, part]) => `${name}: ${words(part)}`)
      .join(', ');
  }
  return words(value);
}

/**
 * What a step's params are for this run. One that leads to nothing is its fallback, or else left out, so what it is given to
 * applies its own default.
 */
export function resolveParams(
  { params = {}, fallbacks = {} }: { params?: Record<string, unknown>; fallbacks?: Record<string, unknown> },
  data: FlowData,
): Record<string, unknown> {
  const names = new Set([...Object.keys(params), ...Object.keys(fallbacks)]);
  return Object.fromEntries(
    [...names]
      .map((name) => [name, resolveValue(params[name], data) ?? resolveValue(fallbacks[name], data)] as const)
      .filter(([, value]) => value !== undefined && value !== null),
  );
}

/** A value with every path in it, wherever it is, put as `change` says */
export const mapPaths = (value: unknown, change: (path: string) => string): unknown =>
  mapTexts(value, (text) => {
    if (isMeantAsPath(text.trim())) return change(text.trim());
    return text.replaceAll(SLOT, (slot, path: string) => slot.replace(path, () => change(path)));
  });

/** Every path a value names, one that leads nowhere the app knows (`$.evnt.title`) among them */
export function pathsIn(value: unknown): string[] {
  const paths: string[] = [];
  mapPaths(value, (path) => {
    paths.push(path);
    return path;
  });
  return paths;
}

const isMeantAsPath = (text: string): boolean => parsePath(text) !== undefined || /^\$\.[a-z][^\s{}]*$/i.test(text);
