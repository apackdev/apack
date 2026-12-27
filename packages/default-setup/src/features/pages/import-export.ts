// What the windows ask to write pages into a folder on disk, and to take them in from one.
import { isDeepStrictEqual } from 'node:util';
import type { ChangesOf } from '@apackdev/sdk/define';
import { create, query, restore, transact, update } from '#generated/ears.ts';
import { directoryAt } from './disk.ts';
import type { Document, PageId } from './entities.ts';
import { onDisk, type DiskScope } from './files.ts';
import type { FolderPage, PageBranch } from './folder.ts';
import { checkPlace, DELETED, putAsFiled } from './places.ts';
import { readPages, writePages, type WrittenFolder } from './transfer.ts';
import { outermost, treeOf, type PagePlace } from './tree.ts';
import { views } from './views.ts';

/** What of a page goes into its file, beside its place */
const FILED = [
  'title',
  'content',
  'type',
  'icon',
  'description',
  'tags',
  'favorite',
  'completed',
  'hideCompleted',
  'path',
] as const satisfies (keyof Document)[];

export interface TakenIn {
  added: number;
  changed: number;
  /** Pages that were here already as the folder has them */
  same: number;
  pictures: number;
  /** What couldn't be read, by file */
  problems: string[];
}

export const importExportCommands = {
  /** Writes pages, each with all that is under it, or every page, into a new folder in `into` */
  exportPages: async ({ ids, into }: { ids?: PageId[]; into: string }, scope: DiskScope): Promise<WrittenFolder> => {
    const tree = treeOf(views.tree());
    const pages = new Map(
      query
        .of('Document')
        .all(FILED)
        .map((page) => [page.id, page]),
    );
    const branchOf = ({ id }: { id: PageId }): PageBranch => ({ page: pages.get(id)!, under: tree.under(id).map(branchOf) });
    const roots = ids
      ? outermost(
          tree,
          ids.filter((id) => tree.page(id)),
        ).map((id) => ({ id }))
      : tree.under();
    if (ids && roots.length === 0) throw scope.refuse('not-found', DELETED);
    return onDisk(scope, async () => writePages(roots.map(branchOf), await directoryAt(into)));
  },

  /**
   * Takes in the pages of a folder. One that is here already, by its id, is changed to what its file says, and comes back
   * from the trash for it. The folder's own pages are put at the place given, or at the end of the top
   */
  importPages: async ({ from, target, position = 'inside' }: { from: string } & Partial<PagePlace>, scope: DiskScope): Promise<TakenIn> => {
    const { pages, ...read } = await onDisk(scope, async () => readPages(await directoryAt(from)));
    return transact(() => {
      checkPlace([], { target, position }, scope);
      return { ...takeIn(pages, { target, position }), ...read };
    });
  },
};

function takeIn(filed: readonly FolderPage[], place: PagePlace): Pick<TakenIn, 'added' | 'changed' | 'same'> {
  const ids = filed.map(({ id }) => id);
  const here = new Map(
    query
      .ids(ids, { includeTrashed: true })
      .all([...FILED, 'trashedAt'])
      .map((page) => [page.id, page]),
  );
  let [added, changed] = [0, 0];
  for (const { id, page, says } of filed) {
    const before = here.get(id);
    if (!before) {
      const { order: _order, ...fields } = page;
      create('Document', { ...fields, id });
      added++;
      continue;
    }
    // A page with others under it can't become a folder on disk
    const canTake = (field: (typeof FILED)[number]) => says.includes(field) && (field !== 'path' || before.path !== undefined);
    const said = FILED.filter((field) => canTake(field) && !isDeepStrictEqual(page[field], before[field]));
    if (said.length > 0) update(id, Object.fromEntries(said.map((field) => [field, page[field]])) as ChangesOf<typeof Document>);
    if (before.trashedAt !== undefined) restore(id);
    if (said.length > 0 || before.trashedAt !== undefined) changed++;
  }
  putAsFiled(filed, place, { withStanding: true });
  return { added, changed, same: filed.length - added - changed };
}
