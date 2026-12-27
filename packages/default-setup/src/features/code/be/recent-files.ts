// The files that were opened, one row for each however often it was.
import { create, destroy, now, query, update } from '#generated/ears.ts';

/** How many are remembered, those of every folder together. Those opened longest ago are forgotten for the ones after. */
export const REMEMBERED = 1000;

/** Remembers that a file was opened just now */
export function noteOpened({ path }: { path: string }): void {
  const known = query.of('RecentFile').where('path', path).first();
  if (known) {
    update(known.id, { openedAt: now() });
    return;
  }
  create('RecentFile', { path, openedAt: now() });
  const excess = query.of('RecentFile').count() - REMEMBERED;
  if (excess <= 0) return;
  for (const id of query.of('RecentFile').orderBy('openedAt').limit(excess).ids()) destroy(id);
}

/** The whole paths of the files that were opened, the last one first */
export const recentFiles = (): string[] =>
  query
    .of('RecentFile')
    .orderBy('openedAt', 'desc')
    .all(['path'])
    .map(({ path }) => path);
