// What the user's own scripts do with the pages, as `services.pages`. The files of a folder on disk they read and write
// themselves: its page says where it is, as `path`.
import type { ChangesOf, NewOf } from '@apackdev/sdk/define';
import { query, transact, update } from './doors.ts';
import type { Document, PageId } from './entities.ts';
import { addPage, DELETED, movePages } from './places.ts';
import { putInTrash } from './trash.ts';
import { titleOf, treeOf, type PagePlace } from './tree.ts';
import { views, type FoundPage } from './views.ts';

/** A script hears of a refusal as of any other failure */
const scope = { refuse: (_kind: string, message: string) => new Error(message) };

type Given = 'title' | 'content' | 'type' | 'tags' | 'icon' | 'favorite' | 'completed' | 'hideCompleted' | 'description';

export const pagesService = {
  /** A page by its id or its short code, `DOC-12` */
  find: (idOrCode: string): Document | undefined =>
    idOrCode.startsWith('Document-')
      ? query.ids(idOrCode as PageId).pickOne()
      : query('Document')
          .where('shortCode', idOrCode.toUpperCase() as Document['shortCode'])
          .pickOne(),

  /** The page the titles lead to from the top: `findByPath(['Work', 'Plans'])` is `Plans` under `Work` */
  findByPath(titles: readonly string[]): Document | undefined {
    const tree = treeOf(views.tree());
    let id: PageId | undefined;
    for (const title of titles) {
      id = tree.under(id).find((page) => titleOf(page) === title)?.id;
      if (!id) return undefined;
    }
    return id && query.ids(id).pickOne();
  },

  /** The pages under one, or at the top, in the user's order */
  list(under?: PageId): Document[] {
    const ids = treeOf(views.tree())
      .under(under)
      .map(({ id }) => id);
    const pages = new Map(
      query
        .ids(ids)
        .pickAll()
        .map((page) => [page.id, page]),
    );
    return ids.map((id) => pages.get(id)!);
  },

  /** The pages that have the words of `text`, or the tag, or both: the best first */
  search: (text: string, tag?: string): FoundPage[] => views.search({ text, tag }),

  /** Makes a page, at the end of the top when it isn't said where, and answers its id */
  add: (page: Pick<NewOf<typeof Document>, Given>, { target, position = 'inside' }: Partial<PagePlace> = {}): PageId =>
    transact(() => addPage(page, { target, position }, scope)),

  /** Changes what it says, and clears what it says is `null` */
  change: (id: PageId, changes: Pick<ChangesOf<typeof Document>, Given>): void =>
    transact(() => {
      if (!query.ids(id).exists()) throw new Error(DELETED);
      update(id, changes);
    }),

  move: (ids: PageId[], place: PagePlace): void => transact(() => movePages(ids, place, scope)),

  /** Puts pages in the trash, with all that is under them */
  trash: (ids: PageId[]): void => transact(() => putInTrash(ids)),
};
