// The trash. A page goes there with all that is under it and comes back with it, for a week.
import { now, query, write } from '#generated/ears.ts';
import type { PageId } from './entities.ts';
import { withoutLinksTo } from './links.ts';
import { hasPlace, put } from './places.ts';

/** How long pages can come back */
const KEPT = 7 * 24 * 60 * 60 * 1000;

export function putInTrash(ids: readonly PageId[]): void {
  // Pages that went there together are known by their time, so no two times are the same
  const [last] = query.trashed('Document').orderBy('trashedAt', 'desc').limit(1).pick(['trashedAt']);
  const at = Math.max(now(), (last?.trashedAt ?? 0) + 1);
  const pages = query.ids(ids).ids();
  const under = query.ids(ids).descendants('has_page', 'Document').ids();
  for (const id of new Set([...pages, ...under])) write(id).trash(at);
}

/** Takes pages out of it, each with what went there with it, to where they were, or to the top when that is gone */
export function takeOut(ids: readonly PageId[]): void {
  const pages = query.trashed.ids(ids).ids();
  for (const id of withWhatWentAlong(pages)) write(id).restore();
  const homeless = pages.filter((id) => !hasPlace(id));
  if (homeless.length > 0) put(homeless, { position: 'inside' });
}

/** Pages of the trash, with those from under them that went there at the same time */
export function withWhatWentAlong(ids: readonly PageId[]): Set<PageId> {
  const all = new Set<PageId>();
  for (const { id, trashedAt } of query.trashed.ids(ids).pick(['trashedAt'])) {
    all.add(id);
    const under = query.trashed.ids(id).descendants('has_page', 'Document').pick(['trashedAt']);
    for (const page of under) if (page.trashedAt === trashedAt) all.add(page.id);
  }
  return all;
}

/** Deletes pages for good. Links to them become plain words */
export function destroy(ids: ReadonlySet<PageId>): void {
  const linking = new Set([...ids].flatMap((id) => query.withTrashed('Document').where('links', id).ids()));
  for (const { id, content } of query.withTrashed.ids([...linking]).pick(['content'])) {
    if (!ids.has(id)) write(id, { touch: false }).set('content', withoutLinksTo(content, ids));
  }
  for (const id of ids) write(id).destroy();
}

/** Deletes what has been there for longer than a week */
export function emptyOfOld(): void {
  const oldest = now() - KEPT;
  const pages = query.trashed('Document').pick(['trashedAt']);
  destroy(new Set(pages.filter((page) => page.trashedAt! < oldest).map(({ id }) => id)));
}
