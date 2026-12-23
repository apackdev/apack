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

/** What a value is once its paths are read. A path by itself is the value it leads to; one in a longer text is written into it */
export function resolveValue(value: unknown, data: FlowData): unknown {
  if (typeof value === 'string') {
    const path = pathIn(value);
    return path ? readPath(data, path) : value.replaceAll(SLOT, (slot, path: string) => writtenAt(path, data) ?? slot);
  }
  if (Array.isArray(value)) return value.map((item) => resolveValue(item, data));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolveValue(item, data)]));
  return value;
}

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
export function mapPaths(value: unknown, change: (path: string) => string): unknown {
  if (Array.isArray(value)) return value.map((item) => mapPaths(item, change));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapPaths(item, change)]));
  if (typeof value !== 'string') return value;
  if (isMeantAsPath(value.trim())) return change(value.trim());
  return value.replaceAll(SLOT, (slot, path: string) => slot.replace(path, () => change(path)));
}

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
