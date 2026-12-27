// The trash. A page goes there with all that is under it and comes back with it, for a week.
import { destroy, now, query, restore, trash, update } from '#generated/ears.ts';
import type { PageId } from './entities.ts';
import { withoutLinksTo } from './links.ts';
import { hasPlace, put } from './places.ts';

/** How long pages can come back */
const KEPT = 7 * 24 * 60 * 60 * 1000;

/** All that is in the trash */
export const everyTrashed = () => query.of('Document', { includeTrashed: true }).where('trashedAt', { isPresent: true });
/** Those of some pages that are in it */
const trashedOf = (ids: readonly PageId[]) => query.ids(ids, { includeTrashed: true }).where('trashedAt', { isPresent: true });

export function putInTrash(ids: readonly PageId[]): void {
  // Pages that went there together are known by their time, so no two times are the same
  const last = everyTrashed().orderBy('trashedAt', 'desc').first(['trashedAt']);
  const at = Math.max(now(), (last?.trashedAt ?? 0) + 1);
  const pages = query.ids(ids).ids();
  const under = query.ids(ids).descendants('has_page', 'Document').ids();
  for (const id of new Set([...pages, ...under])) trash(id, at);
}

/** Takes pages out of it, each with what went there with it, to where they were, or to the top when that is gone */
export function takeOut(ids: readonly PageId[]): void {
  const pages = trashedOf(ids).ids();
  for (const id of withWhatWentAlong(pages)) restore(id);
  const homeless = pages.filter((id) => !hasPlace(id));
  if (homeless.length > 0) put(homeless, { position: 'inside' });
}

/** Pages of the trash, with those from under them that went there at the same time */
export function withWhatWentAlong(ids: readonly PageId[]): Set<PageId> {
  const all = new Set<PageId>();
  for (const { id, trashedAt } of trashedOf(ids).all(['trashedAt'])) {
    all.add(id);
    // The walk also goes on through pages that went there at another time, and through any that aren't there
    const under = query.ids(id, { includeTrashed: true }).descendants('has_page', 'Document').all(['trashedAt']);
    for (const page of under) if (page.trashedAt === trashedAt) all.add(page.id);
  }
  return all;
}

/** Deletes pages for good. Links to them become plain words */
export function destroyPages(ids: ReadonlySet<PageId>): void {
  const linking = new Set([...ids].flatMap((id) => query.of('Document', { includeTrashed: true }).where('links', { contains: id }).ids()));
  for (const { id, content } of query.ids([...linking], { includeTrashed: true }).all(['content'])) {
    if (!ids.has(id)) update(id, { content: withoutLinksTo(content, ids) }, { touch: false });
  }
  for (const id of ids) destroy(id);
}

/** Deletes what has been there for longer than a week */
export function emptyOfOld(): void {
  const old = everyTrashed().where('trashedAt', { lt: now() - KEPT });
  destroyPages(new Set(old.ids()));
}
