// The tree of pages: what stands under what, in which order, and what may be moved where. The `tree` view answers it as
// one list, in the order the tree is drawn, and the window and the commands both read it through what is here.
import { TOP, type Document, type PageId } from './entities.ts';

/** What the tree shows of a page. Typing in a page changes none of it, so typing never draws the tree again */
export const ENTRY_FIELDS = ['title', 'type', 'icon', 'favorite', 'completed', 'hideCompleted', 'path', 'fileChanges'] as const;

export interface PageEntry extends Pick<Document, (typeof ENTRY_FIELDS)[number]> {
  id: PageId;
  /** The page it is under, unless it is at the top */
  parent?: PageId;
}

/** An edge of `has_page`: a page's place under another, or under `TOP` */
export interface Place {
  sourceId: string;
  targetId: string;
  weight: number;
}

export const titleOf = (page: { title: string }): string => page.title.trim() || 'Untitled';

export const isTask = (page: Pick<PageEntry, 'completed'>): boolean => page.completed !== undefined;

/** The word a slash command is typed by: its title, without the slash some give it and without spaces */
export const commandName = (title: string): string => title.trim().replace(/^\/+/, '').replace(/\s+/g, '-');

/** What a slash command says with what was typed after its name: in the places its text has for it, or else after the text */
export const filledIn = (content: string, typed: string): string =>
  (content.includes('$ARGUMENTS') ? content.replaceAll('$ARGUMENTS', () => typed) : `${content}\n\n${typed}`).trim();

/**
 * Rows as one list in tree order: a page, then all that is under it, siblings by their places. A row whose parent isn't
 * among them comes at the top, after what stands there: a page has to be seen somewhere, whoever made it.
 */
export function inTreeOrder<Row extends { id: PageId }>(rows: readonly Row[], places: readonly Place[]): (Row & { parent?: PageId })[] {
  const byId = new Map<string, Row>(rows.map((row) => [row.id, row]));
  const under = new Map<string, Row[]>();
  const placed = new Set<Row>();
  for (const { sourceId, targetId } of places.toSorted((a, b) => a.weight - b.weight)) {
    const row = byId.get(targetId);
    if (!row || (sourceId !== TOP && !byId.has(sourceId))) continue;
    placed.add(row);
    const siblings = under.get(sourceId);
    if (siblings) siblings.push(row);
    else under.set(sourceId, [row]);
  }
  const list: (Row & { parent?: PageId })[] = [];
  const add = (row: Row, parent?: PageId) => {
    list.push(parent ? { ...row, parent } : row);
    for (const child of under.get(row.id) ?? []) add(child, row.id);
  };
  for (const row of under.get(TOP) ?? []) add(row);
  for (const row of rows) if (!placed.has(row)) add(row);
  return list;
}

/** The pages looked up by where they stand, worked out once for a list */
export interface PageTree {
  page(id: string): PageEntry | undefined;
  /** What is under a page, or at the top when none is given, in the user's order */
  under(id?: string): readonly PageEntry[];
  /** The pages a page is under, the topmost first */
  above(id: string): PageEntry[];
}

export function treeOf(pages: readonly PageEntry[]): PageTree {
  const byId = new Map<string, PageEntry>(pages.map((page) => [page.id, page]));
  const under = Map.groupBy<string | undefined, PageEntry>(pages, (page) => page.parent);
  return {
    page: (id) => byId.get(id),
    under: (id) => under.get(id) ?? [],
    above(id) {
      const chain: PageEntry[] = [];
      for (let page = parentOf(id); page; page = parentOf(page.id)) chain.unshift(page);
      return chain;
    },
  };
  function parentOf(id: string): PageEntry | undefined {
    const parent = byId.get(id)?.parent;
    return parent && byId.get(parent);
  }
}

/** What a list of the pages under one shows: what is there, then its completed tasks, unless it hides them */
export function shownUnder(tree: PageTree, parent?: PageEntry): PageEntry[] {
  const [open, completed] = [false, true].map((done) => tree.under(parent?.id).filter((page) => (page.completed ?? false) === done));
  return parent?.hideCompleted ? open : [...open, ...completed];
}

/** The task list a page is, or is in */
export function taskListOf(tree: PageTree, id: string): PageEntry | undefined {
  const page = tree.page(id);
  return page && [page, ...tree.above(id).reverse()].find(({ type }) => type === 'tasklist');
}

/** Where pages are put: beside another, or under it. Without one, at the end of the top */
export interface PagePlace {
  target?: PageId;
  position: 'before' | 'after' | 'inside';
}

/** Why pages can't be put somewhere, or nothing when they can */
export function moveProblem(tree: PageTree, ids: readonly string[], { target, position }: PagePlace): string | undefined {
  if (!target) return undefined;
  const beside = tree.page(target);
  if (!beside) return 'The destination page no longer exists';
  if ([beside, ...tree.above(target)].some(({ id }) => ids.includes(id))) return "A page can't be moved into itself";
  const parent = position === 'inside' ? beside : beside.parent && tree.page(beside.parent);
  if (parent && parent.path !== undefined) return `“${titleOf(parent)}” is a folder on disk and can only contain files`;
  return undefined;
}

/** Those of some pages that aren't under another of them: moving or deleting these takes the rest along */
export const outermost = (tree: PageTree, ids: readonly PageId[]): PageId[] =>
  ids.filter((id) => !tree.above(id).some((page) => ids.includes(page.id)));

/**
 * The pages under a parent once `moved` are put there: beside one of them, or at the end. Those of `moved` that are there
 * already change places.
 */
export function placed<Id extends string>(
  siblings: readonly Id[],
  moved: readonly Id[],
  beside?: { id: string; position: 'before' | 'after' },
): Id[] {
  const others = siblings.filter((id) => !moved.includes(id));
  const at = beside ? others.findIndex((id) => id === beside.id) : -1;
  if (at === -1) return [...others, ...moved];
  return others.toSpliced(beside!.position === 'before' ? at : at + 1, 0, ...moved);
}

/**
 * The pages under a parent once those of `filed` are there too, which is their order somewhere else. What is there already
 * stays where it is, and each of the others comes after the one before it in `filed`.
 */
export function placedAsFiled<Id extends string>(siblings: readonly Id[], filed: readonly Id[]): Id[] {
  const first = filed.find((id) => siblings.includes(id));
  let order = [...siblings];
  for (const [index, id] of filed.entries()) {
    if (siblings.includes(id)) continue;
    const before = filed[index - 1];
    order = placed(order, [id], before ? { id: before, position: 'after' } : first && { id: first, position: 'before' });
  }
  return order;
}
