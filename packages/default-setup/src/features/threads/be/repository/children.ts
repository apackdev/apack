// Rows that are held in an order: read by their parents' links, many at once, and placed after the last one.
import type { Edge } from '@apackdev/sdk/ears';
import type { IdOf } from '@apackdev/sdk/define';
import { query } from '#generated/ears.ts';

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
 * Rows by their ids. Children are read all at once and then looked up here: a read for each would have a message cost what
 * its turn happened to produce (`tests/features/threads/be/query-work.spec.ts`)
 */
export const byId = <T extends { id: IdOf }>(rows: readonly T[]): Map<IdOf, T> => new Map(rows.map((row) => [row.id, row]));

/** What each parent holds, in the order of the links */
export function groupByParent<T>(
  edges: readonly Pick<Edge, 'sourceId' | 'targetId'>[],
  read: (child: IdOf) => T | undefined,
): Map<IdOf, T[]> {
  const held = new Map<IdOf, T[]>();
  for (const { sourceId, targetId } of edges) {
    const child = read(targetId);
    if (child === undefined) continue;
    const mine = held.get(sourceId);
    if (mine) mine.push(child);
    else held.set(sourceId, [child]);
  }
  return held;
}

/** What was appended to each text, by the row that has it: the rows of `type` that these links lead to */
export function segmentsAt(links: readonly Edge[], type: 'BlockText' | 'MessageText'): Map<IdOf, Segment[]> {
  if (links.length === 0) return new Map();
  const rows = byId(
    query
      .ids(links.map(({ targetId }) => targetId))
      .ofType(type)
      .all(['at', 'text']),
  );
  return groupByParent(links, (id): Segment | undefined => rows.get(id));
}

/** The place a link says its child has. One that says none comes last */
function indexOf({ info }: Pick<Edge, 'info'>): number {
  const { index } = (info ?? {}) as { index?: unknown };
  return typeof index === 'number' ? index : Number.MAX_SAFE_INTEGER;
}

/** Links in the order of the places they say */
export const inOrder = <E extends Pick<Edge, 'info'>>(edges: readonly E[]): E[] => [...edges].sort((a, b) => indexOf(a) - indexOf(b));

/** The place of the next child: after the last there is, not their count, which one that was removed would make a place twice */
export function nextIndexOf(edges: ReadonlyArray<Pick<Edge, 'info'>>): number {
  const places = edges.map(indexOf).filter((at) => at !== Number.MAX_SAFE_INTEGER);
  return Math.max(-1, ...places) + 1;
}
