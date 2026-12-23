// What the Pages feature stores: the pages, and where each stands among the others.
import { bool, choice, entity, id, json, list, number, optional, relation, text, type IdOf, type RowOf } from '@apackdev/sdk/define';

/** What a page is when it isn't an ordinary one: a list of tasks, or what a slash command says */
export const PAGE_TYPES = ['tasklist', 'command'] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/** A page. The app calls it that; `Document` is its name in the database */
export const Document = entity(
  {
    title: text({ default: '' }),
    /** Its text, in markdown. The pages under it are never written into it: they are drawn from `contains` */
    content: text({ default: '' }),
    type: optional(choice({ options: PAGE_TYPES })),
    tags: list(text(), { default: [] }),
    /** An emoji */
    icon: optional(text()),
    favorite: bool({ default: false }),
    /** Whether it is done. A page that has it is a task, whatever it stands under */
    completed: optional(bool()),
    /** Its completed tasks are left out where the pages under it are listed */
    hideCompleted: bool({ default: false }),
    /** What a slash command does, in a line: shown beside its name while one is chosen */
    description: optional(text()),
    /** The directory it shows. A page that has it is a folder on disk, and what is under it is read from there */
    path: optional(text()),
    /** How often files in that folder were made, renamed, moved or deleted from here. A window then lists them again */
    fileChanges: optional(number()),
    /** How often the text of one was saved from here. A window that shows one then reads it again */
    fileSaves: optional(number()),
    /** When it was last opened */
    seenAt: optional(number()),
    /** The ids of the pages its text links to, which the `links` projection keeps in step with the text */
    links: list(id('Document'), { default: [] }),
  },
  {
    indexed: ['type', 'tags', 'links'],
    search: { title: 3, tags: 2, description: 1, content: 1 },
    changeOrder: true,
    shortCode: 'DOC',
  },
);
export type Document = RowOf<typeof Document>;
export type PageId = IdOf<'Document'>;

/** What a reference to a page is called in a text, beside those to threads and the rest */
export const PAGE_REFERENCE = 'page';

/** What the pages that are under no other stand under. There is one row of it, `TOP` */
export const PageTree = entity({});
export const TOP: IdOf<'PageTree'> = 'PageTree-top' as IdOf<'PageTree'>;

/** The pages a pack ships, as they were last written. There is one row for each pack, `packPagesOf(pack)` */
export const PackPages = entity({
  /** A hash of each page, by its id. One that is here and isn't a page any more was deleted by the user */
  written: json<Readonly<Record<string, string>>>({ default: {} }),
});
/** The pack a row is about */
export const packOf = (id: IdOf<'PackPages'>): string => id.slice('PackPages-'.length);
export const packPagesOf = (pack: string): IdOf<'PackPages'> => `PackPages-${pack}` as IdOf<'PackPages'>;

export const relations = {
  /**
   * What is under a page, and the only record of it. The weight is the page's place among the others there, from 1, so
   * their order is the user's own.
   */
  contains: relation({ acyclic: true, weighted: true }),
};
