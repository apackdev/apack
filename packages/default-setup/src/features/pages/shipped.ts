// The pages a pack ships, and what happens to them when it ships others. Of each the app keeps one hash of what it wrote
// last. A page that still has it is as the pack left it and follows the pack; one that hasn't is the user's now.
import { createHash } from 'node:crypto';
import type { FiledPage } from './codec.ts';
import type { PageId } from './entities.ts';
import type { FolderPage } from './folder.ts';

/** What of a page a pack says. The rest, where it stands and whether it is a favourite, is the user's from the start */
export type ShippedText = Pick<FiledPage, 'title' | 'content' | 'type' | 'icon' | 'description' | 'tags'>;

export const hashOf = ({ title, content, type, icon, description, tags }: ShippedText): string =>
  createHash('sha256')
    .update(JSON.stringify([title, content, type, icon, description, tags]))
    .digest('base64url');

export interface ShippedChanges {
  /** Each after the one it is under */
  create: FolderPage[];
  update: FolderPage[];
  /** Pages the pack ships no more, as it left them */
  remove: PageId[];
  /** The hash of what was written last, by page, once these are done */
  written: Map<PageId, string>;
}

/**
 * What to do so a pack's pages are what it ships now. `written` is what the last time answered, and `pages` the pages
 * there are. One that was written and isn't there was deleted, and stays so.
 */
export function shippedChanges(
  shipped: readonly FolderPage[],
  written: ReadonlyMap<PageId, string>,
  pages: ReadonlyMap<PageId, ShippedText>,
): ShippedChanges {
  const changes: ShippedChanges = { create: [], update: [], remove: [], written: new Map() };
  for (const item of shipped) {
    const { id } = item;
    const [now, before] = [hashOf(item.page), written.get(id)];
    const page = pages.get(id);
    if (!page && before === undefined) changes.create.push(item);
    const follows = page !== undefined && before !== undefined && before !== now && hashOf(page) === before;
    if (follows) changes.update.push(item);
    changes.written.set(id, before === undefined || follows ? now : before);
  }
  for (const [id, before] of written) {
    const page = pages.get(id);
    if (!changes.written.has(id) && page && hashOf(page) === before) changes.remove.push(id);
  }
  return changes;
}
