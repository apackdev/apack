// The files that were opened, one row for each however often it was.
import { create, now, query, write } from '#generated/ears.ts';

/** How many are remembered, those of every folder together. Those opened longest ago are forgotten for the ones after. */
export const REMEMBERED = 1000;

/** Remembers that a file was opened just now */
export function noteOpened({ path }: { path: string }): void {
  const known = query('RecentFile').where('path', path).pickOne();
  if (known) {
    write(known.id).set('openedAt', now());
    return;
  }
  create('RecentFile', { path, openedAt: now() });
  const excess = query('RecentFile').count() - REMEMBERED;
  if (excess <= 0) return;
  for (const id of query('RecentFile').orderBy('openedAt').limit(excess).ids()) write(id).destroy();
}

/** The whole paths of the files that were opened, the last one first */
export const recentFiles = (): string[] =>
  query('RecentFile')
    .orderBy('openedAt', 'desc')
    .pick(['path'])
    .map(({ path }) => path);
