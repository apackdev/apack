// What the windows ask of the pages: to make, write, move and delete them. Each is one unit, so one that is refused has
// done nothing.
import type { ChangesOf, CommandScope, NewOf } from '@apackdev/sdk/define';
import { mergeText } from '@apackdev/sdk/utils/pure';
import { create, now, query, update } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { readPageFile } from './codec.ts';
import { changePage, tellOf, userChanged } from './changes.ts';
import type { Document, PageId } from './entities.ts';
import { addPage, checkPlace, DELETED, movePages, put } from './places.ts';
import { destroyPages, everyTrashed, putInTrash, takeOut, withWhatWentAlong } from './trash.ts';
import type { PagePlace } from './tree.ts';

/** The texts of a page, which are saved as they are typed */
export type PageText = 'title' | 'content' | 'description';
type Said = 'type' | 'icon' | 'tags' | 'completed' | 'favorite';
export type NewPage = Pick<NewOf<typeof Document>, PageText | Said>;
export type PageChanges = Pick<ChangesOf<typeof Document>, 'title' | 'hideCompleted' | Said>;

export const commands = {
  /** Makes a page, at the end of the top when it isn't said where */
  add: ({ page = {}, target, position = 'inside' }: { page?: NewPage } & Partial<PagePlace>, scope: CommandScope<'invalid'>): PageId =>
    addPage(page, { target, position }, scope),

  /** Makes a page of each markdown or text file, in their order */
  addPages: (
    { files, target, position = 'inside' }: { files: { name: string; text: string }[] } & Partial<PagePlace>,
    scope: CommandScope<'invalid'>,
  ): PageId[] => {
    const tree = checkPlace([], { target, position }, scope);
    const ids = files.map(({ name, text }) => {
      const { title, content, type, icon, tags, completed, description, favorite, hideCompleted } = readPageFile(
        text,
        nameWithoutEnd(name),
      ).page;
      return create('Document', { title, content, type, icon, tags, completed, description, favorite, hideCompleted });
    });
    put(ids, { target, position }, tree);
    for (const id of ids) tellOf('page.created', id);
    return ids;
  },

  /**
   * Stores a text of a page that was typed over `base`, and answers what is stored then: what others changed elsewhere in
   * it meanwhile is kept. Where they changed the same lines it is refused, with what they wrote
   */
  save: (
    { id, field, text, base }: { id: PageId; field: PageText; text: string; base: string },
    { refuse }: CommandScope<{ 'not-found': {}; changed: { text: string } }>,
  ): { text: string } => {
    // Also in the trash, where what was typed when the page went there would be lost otherwise
    const page = query.ids(id, { includeTrashed: true }).first([field]);
    if (!page) throw refuse('not-found', DELETED);
    const stored = page[field] ?? '';
    const merged = mergeText(base, stored, text);
    if (merged === undefined) throw refuse('changed', 'This page changed while you were editing it', { text: stored });
    if (merged !== stored) {
      const changes: ChangesOf<typeof Document> = {};
      if (field === 'description') changes.description = merged || null;
      else changes[field] = merged;
      update(id, changes);
      userChanged(id);
    }
    return { text: merged };
  },

  /** Changes what a page is besides its text. `null` clears what it may be without: `{ completed: null }` is no task */
  change: ({ id, changes }: { id: PageId; changes: PageChanges }, { refuse }: CommandScope<'not-found'>): void => {
    if (!query.ids(id).exists()) throw refuse('not-found', DELETED);
    changePage(id, changes);
    userChanged(id);
  },

  /** Notes that a page was opened */
  seen: ({ id }: { id: PageId }): void => {
    if (query.ids(id).exists()) update(id, { seenAt: now() }, { touch: false });
  },

  move: ({ ids, ...place }: { ids: PageId[] } & PagePlace, scope: CommandScope<'invalid'>): void => movePages(ids, place, scope),

  /** Puts pages in the trash, each with all that is under it */
  trash: ({ ids }: { ids: PageId[] }): void => putInTrash(ids),

  restore: ({ ids }: { ids: PageId[] }, { refuse }: CommandScope<'not-found'>): void => {
    if (ids.some((id) => !query.ids(id, { includeTrashed: true }).exists()))
      throw refuse('not-found', "Permanently deleted pages can't be restored");
    takeOut(ids);
  },

  /** Deletes pages that are in the trash for good, each with what went there with it */
  destroy: ({ ids }: { ids: PageId[] }): void => destroyPages(withWhatWentAlong(ids)),

  emptyTrash: (): void => destroyPages(new Set(everyTrashed().ids())),

  /** Gives a tag another name on every page that has it. One that has the new name already keeps one of them */
  renameTag: ({ name, to }: { name: string; to: string }, { refuse }: CommandScope<'invalid'>): void => {
    const said = to.trim();
    if (!said) throw refuse('invalid', 'A tag needs a name');
    if (said !== name) replaceTag(name, said);
  },

  removeTag: ({ name }: { name: string }): void => replaceTag(name, undefined),

  /** Keeps a tag among those that are offered for a page, whether or not one has it, in a colour or in none */
  keepTag: ({ name, color }: { name: string; color?: string }, { refuse }: CommandScope<'invalid'>): void => {
    const said = name.trim();
    if (!said) throw refuse('invalid', 'A tag needs a name');
    const held = settingsOf('pages');
    const { tags } = held.get();
    const kept = { name: said, ...(color !== undefined && { color }) };
    const isListed = tags.some((tag) => tag.name === said);
    held.set({ path: ['tags'], value: isListed ? tags.map((tag) => (tag.name === said ? kept : tag)) : [...tags, kept] });
  },
};

const nameWithoutEnd = (name: string): string => name.replace(/\.[^.]+$/, '');

function replaceTag(name: string, by: string | undefined): void {
  const replaced = (tags: readonly string[]) => [...new Set(tags.flatMap((tag) => (tag === name ? (by ?? []) : tag)))];
  for (const { id, tags } of query.of('Document', { includeTrashed: true }).where('tags', { contains: name }).all(['tags'])) {
    update(id, { tags: replaced(tags) }, { touch: false });
  }
  const held = settingsOf('pages');
  const { tags } = held.get();
  // A tag that takes the name of another takes its colour too
  const isJoined = by === undefined || tags.some((tag) => tag.name === by);
  const listed = isJoined ? tags.filter((tag) => tag.name !== name) : tags.map((tag) => (tag.name === name ? { ...tag, name: by } : tag));
  held.set({ path: ['tags'], value: listed });
}
