// Where pages stand among the others, as it is written: one `has_page` edge into each, weighted from 1 on under a parent.
// A page in the trash keeps its place, so that it comes back to it.
import type { CommandScope, NewOf } from '@apackdev/sdk/define';
import { create, link, query, unlink } from '#generated/ears.ts';
import { tellOf } from './changes.ts';
import { TOP, type Document, type PageId } from './entities.ts';
import type { FolderPage } from './folder.ts';
import { moveProblem, outermost, placed, placedAsFiled, treeOf, type PagePlace, type PageTree } from './tree.ts';
import { views } from './views.ts';

type Parent = PageId | typeof TOP;
type Refusing = Pick<CommandScope<'invalid'>, 'refuse'>;

const parentOf = (id: PageId): Parent | undefined =>
  query.ids(id, { includeTrashed: true }).in('has_page', ['Document', 'PageTree']).limit(1).ids()[0];

/** Whether a page stands somewhere: at the top, or under a page that isn't in the trash */
export function hasPlace(id: PageId): boolean {
  const parent = parentOf(id);
  return parent === TOP || (parent !== undefined && query.ids(parent).exists());
}

/** Refuses a place that pages can't be put in, and answers the tree as it is */
export function checkPlace(ids: readonly PageId[], place: PagePlace, { refuse }: Refusing): PageTree {
  const tree = treeOf(views.tree());
  const problem = ids.every((id) => tree.page(id)) ? moveProblem(tree, ids, place) : DELETED;
  if (problem) throw refuse('invalid', problem);
  return tree;
}

export const DELETED = 'This page was deleted';

export function addPage(page: NewOf<typeof Document>, place: PagePlace, scope: Refusing): PageId {
  const tree = checkPlace([], place, scope);
  const id = create('Document', page);
  put([id], place, tree);
  tellOf('page.created', id);
  return id;
}

/** Moves pages, each with what is under it */
export function movePages(ids: readonly PageId[], place: PagePlace, scope: Refusing): void {
  const tree = checkPlace(ids, place, scope);
  put(outermost(tree, ids), place, tree);
}

/** Puts pages somewhere in the tree, wherever they were */
export function put(ids: readonly PageId[], { target, position }: PagePlace, tree = treeOf(views.tree())): void {
  const parent = (position === 'inside' ? target : target && tree.page(target)?.parent) ?? TOP;
  const beside = target && position !== 'inside' ? { id: target, position } : undefined;
  arrange(parent, tree, (siblings) => placed(siblings, ids, beside));
}

/**
 * Puts pages where the folder they were read from has them: each under the same page and after the same one, and those
 * at the folder's top at `place`. One that stands somewhere already is moved under its page only `withStanding`, and
 * never when it has that page under it here.
 */
export function putAsFiled(filed: readonly FolderPage[], place: PagePlace, { withStanding }: { withStanding: boolean }): void {
  const tree = treeOf(views.tree());
  // Only files go under a folder on disk
  const holdsPages = (id: PageId) => tree.page(id) !== undefined && tree.page(id)?.path === undefined;
  const shown = filed.filter(({ id }) => tree.page(id));
  // Asked before any is put, since that gives the others a place at the top, where they are shown until then
  const homeless = new Set(shown.map(({ id }) => id).filter((id) => !hasPlace(id)));
  for (const [parent, pages] of Map.groupBy(shown, (page) => (page.parent && holdsPages(page.parent) ? page.parent : undefined))) {
    const ids = pages.map(({ id }) => id);
    if (!parent) {
      put(
        ids.filter((id) => homeless.has(id)),
        place,
        tree,
      );
      continue;
    }
    // Looked up now, since the pages before these were moved
    const above = new Set<string>(query.ids(parent, { includeTrashed: true }).ancestors('has_page', 'Document').ids());
    const goes = (id: PageId) => !above.has(id) && (withStanding || homeless.has(id));
    arrange(parent, tree, (siblings) =>
      placedAsFiled(
        siblings,
        ids.filter((id) => siblings.includes(id) || goes(id)),
      ),
    );
  }
}

/** Makes what `order` answers the pages under a parent, given those there are, the ones in the trash too */
function arrange(parent: Parent, tree: PageTree, order: (siblings: PageId[]) => PageId[]): void {
  if (parent === TOP && !query.ids(TOP).exists()) create('PageTree', { id: TOP });
  const places = new Map<PageId, number | undefined>(
    query
      .ids<'Document' | 'PageTree'>(parent, { includeTrashed: true })
      .outEdges('has_page', 'Document')
      .toSorted((a, b) => a.weight - b.weight)
      .map((place) => [place.targetId, place.weight]),
  );
  // One that something else left without a place is shown at the end of the top, so that is where it stands
  if (parent === TOP) for (const { id } of tree.under()) if (!places.has(id)) places.set(id, undefined);

  for (const [index, id] of order([...places.keys()]).entries()) {
    const place = places.get(id);
    if (place === index + 1) continue;
    const from = place === undefined ? parentOf(id) : undefined;
    if (from) unlink(from, 'has_page', id);
    link(parent, 'has_page', id, { weight: index + 1 });
  }
}
