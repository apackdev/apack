// Rows that are held in an order: read by their parents' links, many at once, and placed after the last one.
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';

/** Characters that follow what a text is kept as, `at` being where in it they start */
export interface Segment {
  id: IdOf;
  at: number;
  text: string;
}

/** A text with what was appended to it since */
export function splice(text: unknown, segments: readonly Segment[]): string {
  const inOrder = [...segments].sort((a, b) => a.at - b.at);
  return inOrder.reduce((whole, segment) => whole.slice(0, segment.at) + segment.text, typeof text === 'string' ? text : '');
}

/**
 * Rows by their ids, in one read of the engine however many there are: a read for each would have a message cost what its
 * turn happened to produce (`tests/features/threads/be/query-work.spec.ts`)
 */
export function rowsByIdOf<const F extends readonly string[]>(ids: readonly IdOf[], fields: F): Map<IdOf, Record<string, unknown>> {
  if (ids.length === 0) return new Map();
  const rows = query.ids(ids).pick(fields as never) as unknown as Array<Record<string, unknown>> | null;
  return new Map((rows ?? []).map((row) => [row.id as IdOf, row]));
}

interface Edge {
  source: IdOf;
  target: IdOf;
  info?: unknown;
}

/** What each parent holds, in the order of the links */
export function groupByParent<T>(edges: readonly Edge[], read: (child: IdOf) => T | undefined): Map<IdOf, T[]> {
  const held = new Map<IdOf, T[]>();
  for (const { source, target } of edges) {
    const child = read(target);
    if (child === undefined) continue;
    const mine = held.get(source);
    if (mine) mine.push(child);
    else held.set(source, [child]);
  }
  return held;
}

/** The place a link says its child has. One that says none comes last */
function indexOf({ info }: Pick<Edge, 'info'>): number {
  const { index } = (info ?? {}) as { index?: unknown };
  return typeof index === 'number' ? index : Number.MAX_SAFE_INTEGER;
}

/** Links in the order of the places they say */
export const inOrder = <E extends Edge>(edges: readonly E[]): E[] => [...edges].sort((a, b) => indexOf(a) - indexOf(b));

/** The place of the next child: after the last there is, not their count, which one that was removed would make a place twice */
export function nextIndexOf(edges: ReadonlyArray<Pick<Edge, 'info'>>): number {
  const places = edges.map(indexOf).filter((at) => at !== Number.MAX_SAFE_INTEGER);
  return Math.max(-1, ...places) + 1;
}
