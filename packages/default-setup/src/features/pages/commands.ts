// What the windows ask of the pages: to make, write, move and delete them. Each is one unit, so one that is refused has
// done nothing.
import type { ChangesOf, CommandScope, NewOf } from '@apackdev/sdk/define';
import { mergeText } from '@apackdev/sdk/utils/pure';
import { readPageFile } from './codec.ts';
import { create, now, query, settingsOf, update, write } from './doors.ts';
import { TOP, type Document, type PageId } from './entities.ts';
import { withoutLinksTo } from './links.ts';
import { moveProblem, outermost, placed, treeOf, type PagePlace, type PageTree } from './tree.ts';
import { views } from './views.ts';

type Written = 'title' | 'content' | 'type' | 'icon' | 'tags' | 'completed' | 'description';
export type NewPage = Pick<NewOf<typeof Document>, Written | 'favorite'>;
export type PageChanges = Pick<ChangesOf<typeof Document>, Exclude<Written, 'content'> | 'favorite' | 'hideCompleted'>;

type Refuse<Kind extends string> = Pick<CommandScope<Kind>, 'refuse'>;

const DELETED = 'This page was deleted';

export const commands = {
  /** Makes a page, at the end of the top when it isn't said where */
  add: ({ target, position = 'inside', ...page }: NewPage & Partial<PagePlace>, { refuse }: CommandScope<'invalid'>): PageId => {
    const tree = checkPlace([], { target, position }, { refuse });
    const id = create('Document', page).id();
    put([id], { target, position }, tree);
    return id;
  },

  /** Makes a page of each markdown or text file, in their order */
  addFiles: (
    { files, target, position = 'inside' }: { files: { name: string; text: string }[] } & Partial<PagePlace>,
    { refuse }: CommandScope<'invalid'>,
  ): PageId[] => {
    const tree = checkPlace([], { target, position }, { refuse });
    const ids = files.map(({ name, text }) => {
      const { title, content, type, icon, tags, completed, description, favorite, hideCompleted } = readPageFile(
        text,
        nameWithoutEnd(name),
      ).page;
      return create('Document', { title, content, type, icon, tags, completed, description, favorite, hideCompleted }).id();
    });
    put(ids, { target, position }, tree);
    return ids;
  },

  /**
   * Stores a title or a text that was typed over `base`, and answers what is stored then: what others changed elsewhere
   * in it meanwhile is kept. Where they changed the same lines it is refused, with what they wrote
   */
  save: (
    { id, field, text, base }: { id: PageId; field: 'title' | 'content'; text: string; base: string },
    { refuse }: CommandScope<{ gone: {}; changed: { text: string } }>,
  ): { text: string } => {
    // Also in the trash, where what was typed when the page went there would be lost otherwise
    const page = query.withTrashed.ids(id).pickOne([field]);
    if (!page) throw refuse('gone', DELETED);
    const merged = mergeText(base, page[field], text);
    if (merged === undefined) throw refuse('changed', 'It was changed in another window', { text: page[field] });
    if (merged !== page[field]) write(id).set(field, merged);
    return { text: merged };
  },

  /** Changes what a page is besides its text. `null` clears what it may be without: `{ completed: null }` is no task */
  change: ({ id, changes }: { id: PageId; changes: PageChanges }, { refuse }: CommandScope<'gone'>): void => {
    if (!query.ids(id).exists()) throw refuse('gone', DELETED);
    update(id, changes);
  },

  /** Notes that a page was opened */
  seen: ({ id }: { id: PageId }): void => {
    if (query.ids(id).exists()) write(id, { touch: false }).set('seenAt', now());
  },

  move: ({ ids, target, position }: { ids: PageId[] } & PagePlace, { refuse }: CommandScope<'invalid'>): void => {
    const tree = checkPlace(ids, { target, position }, { refuse });
    put(outermost(tree, ids), { target, position }, tree);
  },

  /** Puts pages in the trash, each with all that is under it */
  trash: ({ ids }: { ids: PageId[] }): void => {
    // Pages that went there together are known by their time, so no two times are the same
    const last = Math.max(
      0,
      ...query
        .trashed('Document')
        .pick(['trashedAt'])
        .map((page) => page.trashedAt!),
    );
    const at = Math.max(now(), last + 1);
    const pages = query.ids(ids).ids();
    const under = query.ids(ids).descendants('contains', 'Document').ids();
    for (const id of new Set([...pages, ...under])) write(id).trash(at);
  },

  /** Takes pages out of the trash, each with what went there with it, to where they were, or to the top when that is gone */
  restore: ({ ids }: { ids: PageId[] }, { refuse }: CommandScope<'gone'>): void => {
    if (ids.some((id) => !query.withTrashed.ids(id).exists())) throw refuse('gone', 'It was deleted for good');
    const roots = query.trashed.ids(ids).ids();
    for (const id of withWhatWentAlong(roots)) write(id).restore();
    const homeless = roots.filter((id) => {
      const parent = parentOf(id);
      return parent !== TOP && !(parent && query.ids(parent).exists());
    });
    if (homeless.length > 0) put(homeless, { position: 'inside' }, treeOf(views.tree()));
  },

  /** Deletes pages that are in the trash for good, each with what went there with it. Links to them become plain words */
  destroy: ({ ids }: { ids: PageId[] }): void => destroy(withWhatWentAlong(query.trashed.ids(ids).ids())),

  emptyTrash: (): void => destroy(new Set(query.trashed('Document').ids())),

  /** Gives a tag another name on every page that has it. One that has the new name already keeps one of them */
  renameTag: ({ name, to }: { name: string; to: string }, { refuse }: CommandScope<'invalid'>): void => {
    const said = to.trim();
    if (!said) throw refuse('invalid', 'A tag needs a name');
    if (said !== name) replaceTag(name, said);
  },

  removeTag: ({ name }: { name: string }): void => replaceTag(name, undefined),
};

const nameWithoutEnd = (name: string): string => name.replace(/\.[^.]+$/, '');

const parentOf = (id: PageId): PageId | typeof TOP | undefined =>
  query.withTrashed.ids(id).in('contains', ['Document', 'PageTree']).first() as PageId | typeof TOP | undefined;

/** Refuses a place that pages can't be put in, and answers the tree as it is */
function checkPlace(ids: readonly PageId[], place: PagePlace, { refuse }: Refuse<'invalid'>): PageTree {
  const tree = treeOf(views.tree());
  const problem = ids.every((id) => tree.page(id)) ? moveProblem(tree, ids, place) : DELETED;
  if (problem) throw refuse('invalid', problem);
  return tree;
}

/** Puts pages somewhere in the tree, wherever they were. Those that are in the trash there keep their places too */
function put(ids: readonly PageId[], { target, position }: PagePlace, tree: PageTree): void {
  const parent = (position === 'inside' ? target : target && tree.page(target)?.parent) ?? TOP;
  if (parent === TOP && !query.ids(TOP).exists()) create('PageTree', { id: TOP });
  const places = new Map<PageId, number | undefined>(
    query.withTrashed
      .ids<'Document' | 'PageTree'>(parent)
      .outEdges('contains', 'Document')
      .toSorted((a, b) => a.weight! - b.weight!)
      .map((place) => [place.target, place.weight]),
  );
  // One that something else left without a place is shown at the end of the top, so that is where it stands
  if (parent === TOP) for (const { id } of tree.under()) if (!places.has(id)) places.set(id, undefined);

  const beside = target && position !== 'inside' ? { id: target, position } : undefined;
  for (const [index, id] of placed([...places.keys()], ids, beside).entries()) {
    const place = places.get(id);
    if (place === index + 1) continue;
    const from = place === undefined ? parentOf(id) : undefined;
    if (from) write(from).unlink('contains', id);
    write(parent).link('contains', id, { weight: index + 1 });
  }
}

/** Pages of the trash, with those from under them that went there at the same time */
function withWhatWentAlong(ids: readonly PageId[]): Set<PageId> {
  const all = new Set<PageId>();
  for (const { id, trashedAt } of query.trashed.ids(ids).pick(['trashedAt'])) {
    all.add(id);
    const under = query.trashed.ids(id).descendants('contains', 'Document').pick(['trashedAt']);
    for (const page of under) if (page.trashedAt === trashedAt) all.add(page.id);
  }
  return all;
}

function destroy(ids: ReadonlySet<PageId>): void {
  const linking = new Set([...ids].flatMap((id) => query.withTrashed('Document').where('links', id).ids()));
  for (const { id, content } of query.withTrashed.ids([...linking]).pick(['content'])) {
    if (!ids.has(id)) write(id, { touch: false }).set('content', withoutLinksTo(content, ids));
  }
  for (const id of ids) write(id).destroy();
}

function replaceTag(name: string, by: string | undefined): void {
  const replaced = (tags: readonly string[]) => [...new Set(tags.flatMap((tag) => (tag === name ? (by ?? []) : tag)))];
  for (const { id, tags } of query.withTrashed('Document').where('tags', name).pick(['tags'])) {
    write(id, { touch: false }).set('tags', replaced(tags));
  }
  const held = settingsOf('pages');
  const { tags } = held.get();
  // A tag that takes the name of another takes its colour too
  const isJoined = by === undefined || tags.some((tag) => tag.name === by);
  const listed = isJoined ? tags.filter((tag) => tag.name !== name) : tags.map((tag) => (tag.name === name ? { ...tag, name: by } : tag));
  held.set({ path: ['tags'], value: listed });
}
