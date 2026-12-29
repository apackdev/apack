// What the windows read of the pages, live. The tree reads no page's text, so typing in one is heard by the windows that
// show it and by no other.
import type { Mark } from '@apackdev/sdk/define';
import { query } from '#generated/ears.ts';
import { packOf, type Document, type PageId } from './entities.ts';
import { beginningOf, excerptOf } from './excerpt.ts';
import { referencesIn, type Reference } from './links.ts';
import { hashOf } from './shipped.ts';
import { commandName, ENTRY_FIELDS, inTreeOrder, type PageEntry } from './tree.ts';

/** A page where a list names it */
const LISTED = ['title', 'type', 'icon', 'completed', 'path'] as const;
export interface ListedPage extends Pick<Document, (typeof LISTED)[number]> {
  id: PageId;
}

const SHOWN = [
  ...LISTED,
  'content',
  'tags',
  'favorite',
  'hideCompleted',
  'description',
  'shortCode',
  'createdAt',
  'updatedAt',
  'trashedAt',
] as const;
/** A page as it is shown when it is open */
export interface OpenPage extends Pick<Document, (typeof SHOWN)[number]> {
  id: PageId;
  /** Whether a pack ships it and it isn't what the pack wrote any more, so it can be put back */
  isChanged: boolean;
}

/** A page that was found, with the words it was found by marked in its title and in a line of what it says */
export interface FoundPage extends ListedPage {
  tags: string[];
  titleMarks: readonly Mark[];
  text: string;
  textMarks: readonly Mark[];
}

/** A page in the trash, with how many went there with it from under it */
export interface TrashedPage extends ListedPage {
  trashedAt: number;
  under: number;
}

/** A page that is a slash command */
export interface PageCommand {
  id: PageId;
  /** What it is typed by, without the slash */
  name: string;
  description?: string;
  /** What it says, for `filledIn`. One that says nothing names a command that a flow carries out */
  content: string;
  /** What that refers to, which goes with it */
  references: Reference[];
}

const SEARCHED = [...LISTED, 'tags', 'content', 'description'] as const;
/** How many pages a search reads, and how many it answers of them */
const MOST_READ = 100;
const MOST_FOUND = 40;

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const views = {
  /** Every page as the tree shows it, in the order it is drawn */
  tree: (): PageEntry[] =>
    inTreeOrder(query.of('Document').all(ENTRY_FIELDS), query.ofTypes(['Document', 'PageTree']).outEdges('has_page', 'Document')),

  /** A page to show. One in the trash still is, and says since when. `null` is one that is gone for good */
  byId: ({ id }: { id: PageId }): OpenPage | null => {
    const page = query.ids(id, { includeTrashed: true }).first(SHOWN);
    if (!page) return null;
    const packs = query.of('PackPages').all(['written']);
    const written = packs.map((pack) => pack.written[id]).find((hash) => hash !== undefined);
    return { ...page, isChanged: written !== undefined && written !== hashOf(page) };
  },

  /** The pages whose text links to one */
  backlinks: ({ id }: { id: PageId }): ListedPage[] =>
    query.of('Document').where('links', { contains: id }).orderBy('title', 'asc', { locale: 'en' }).all(LISTED),

  /** The pages that have the words of `text`, or the tag, or both: the best first */
  search: ({ text, tag }: { text: string; tag?: string }): FoundPage[] => {
    const among = tag === undefined ? query.of('Document') : query.of('Document').where('tags', { contains: tag });
    if (!text.trim())
      return tag === undefined
        ? []
        : among
            .orderBy('title', 'asc', { locale: 'en' })
            .limit(MOST_FOUND)
            .all(SEARCHED)
            .map((page) => asFound(page));
    return among
      .search(text, { prefix: true })
      .limit(MOST_READ)
      .hits({ fields: SEARCHED, highlights: true })
      .flatMap(({ row, highlights = {} }) => {
        const marksIn = (field: string) => (highlights[field] ?? []).map(([, from, to]): Mark => [from, to]);
        const excerpt = excerptOf(row.content, marksIn('content')) ?? excerptOf(row.description ?? '', marksIn('description'));
        // Nobody who looks for a word means the address of a link
        const isSeen = excerpt ?? highlights.title ?? highlights.tags;
        return isSeen ? asFound(row, marksIn('title'), excerpt) : [];
      })
      .slice(0, MOST_FOUND);
  },

  /** Every page as a text can refer to it: those that were open last first, then by their titles */
  references: () =>
    query
      .of('Document')
      .orderBy('title', 'asc', { locale: 'en' })
      .all(['title', 'shortCode', 'seenAt'])
      .toSorted((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0)),

  /** The pages that were open last, the latest first */
  recent: ({ limit }: { limit: number }): (ListedPage & { seenAt: number })[] =>
    query
      .of('Document')
      .where('seenAt', { isPresent: true })
      .orderBy('seenAt', 'desc')
      .limit(limit)
      .all([...LISTED, 'seenAt'])
      .map((page) => ({ ...page, seenAt: page.seenAt! })),

  /** What is in the trash, the latest first. Pages that went there with the one they are under aren't listed */
  trash: (): TrashedPage[] => {
    const pages = query
      .of('Document', { includeTrashed: true })
      .where('trashedAt', { isPresent: true })
      .all([...LISTED, 'trashedAt']);
    const byId = new Map<string, (typeof pages)[number]>(pages.map((page) => [page.id, page]));
    const parents = new Map<string, string>(
      query
        .ids(
          pages.map(({ id }) => id),
          { includeTrashed: true },
        )
        .outEdges('has_page', 'Document')
        .map(({ sourceId, targetId }) => [targetId, sourceId]),
    );
    const wentWith = (page: (typeof pages)[number]): (typeof pages)[number] => {
      const parent = byId.get(parents.get(page.id) ?? '');
      return parent && parent.trashedAt === page.trashedAt ? wentWith(parent) : page;
    };
    return [...Map.groupBy(pages, wentWith)]
      .map(([page, together]) => ({ ...page, trashedAt: page.trashedAt!, under: together.length - 1 }))
      .toSorted((a, b) => b.trashedAt - a.trashedAt);
  },

  /** The slash commands, by the names they are typed by */
  commands: (): PageCommand[] =>
    query
      .of('Document')
      .where('type', 'command')
      .all(['title', 'description', 'content'])
      .flatMap(({ id, title, description, content }) => {
        const name = commandName(title);
        return name ? [{ id, name, content, references: referencesIn(content), ...(description && { description }) }] : [];
      })
      .toSorted((a, b) => byName.compare(a.name, b.name)),

  /** The tags pages have, with how many have each */
  tags: (): { name: string; count: number }[] => {
    const counts = Map.groupBy(
      query
        .of('Document')
        .all(['tags'])
        .flatMap(({ tags }) => tags),
      (tag) => tag,
    );
    return [...counts].map(([name, pages]) => ({ name, count: pages.length })).toSorted((a, b) => byName.compare(a.name, b.name));
  },

  /** How many of the pages that each pack ships are deleted, by the pack's id. They can be brought back */
  deletedOfPacks: (): Record<string, number> =>
    Object.fromEntries(
      query
        .of('PackPages')
        .all(['written'])
        .map(({ id, written }) => {
          const ids = Object.keys(written) as PageId[];
          return [packOf(id), ids.length - query.ids(ids).count()];
        }),
    ),

  /** How often the text of a file in a folder on disk was saved from one of the windows */
  fileSaves: ({ id }: { id: PageId }): number => query.ids(id).first(['fileSaves'])?.fileSaves ?? 0,
};

type SearchedPage = Pick<Document, (typeof SEARCHED)[number]> & { id: PageId };

const asFound = (
  { content, description, ...page }: SearchedPage,
  titleMarks: readonly Mark[] = [],
  { text, marks } = beginningOf(description || content),
): FoundPage => ({ ...page, titleMarks, text, textMarks: marks });
