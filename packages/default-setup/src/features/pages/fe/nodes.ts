// The rows the trees of pages are drawn from, and what putting some of them elsewhere asks for. The files of a folder on
// disk stand under its page in the same tree.
import type { TreeNode, TreePlace } from '@apackdev/ui/design/Tree';
import type { DiskEntry } from '../disk.ts';
import type { PageId } from '../entities.ts';
import type { PageFile } from '../files.ts';
import { moveProblem, titleOf, type PageEntry, type PagePlace, type PageTree } from '../tree.ts';

/** What a row is about: a page, or a file in the folder that the page `id` shows */
export type Item = { page: PageEntry } | { id: PageId; entry: DiskEntry };
export type Node = TreeNode<Item>;

/** What is in a folder on disk, or why that couldn't be read */
export type Listing = { entries: readonly DiskEntry[] } | { problem: string };

/** The name a folder goes by among the rows and the listings. The one a page shows is the page */
export const nodeIdOf = ({ id, file }: PageFile): string => (file ? `${id}/${file}` : id);

/** The folders on disk that are seen open, when these rows are open */
export const openFolders = (tree: PageTree, open: ReadonlySet<string>): PageFile[] =>
  [...open].flatMap((name) => {
    const end = name.indexOf('/');
    const [id, file] = end < 0 ? [name, ''] : [name.slice(0, end), name.slice(end + 1)];
    const page = tree.page(id);
    if (page?.path === undefined) return [];
    const above: string[] = tree.above(id).map((other) => other.id);
    for (let folder = file; folder; folder = parentOf(folder)) above.push(nodeIdOf({ id: page.id, file: parentOf(folder) }));
    return above.every((other) => open.has(other)) ? [{ id: page.id, file }] : [];
  });

/**
 * The rows of these pages with all that is under them. `under` answers what a page has under it, and `listed` what a
 * folder on disk holds, for those that were read
 */
export function nodesOf(
  pages: readonly PageEntry[],
  under: (page: PageEntry) => readonly PageEntry[],
  listed: (folder: PageFile) => Listing | undefined = () => undefined,
): Node[] {
  return pages.map((page) => {
    const node = { id: page.id, name: titleOf(page), isFaint: page.completed === true, data: { page } };
    if (page.path !== undefined) return { ...node, ...folderOf({ id: page.id, file: '' }, listed) };
    const children = under(page);
    return children.length > 0 ? { ...node, children: nodesOf(children, under, listed) } : node;
  });
}

function folderOf(folder: PageFile, listed: (folder: PageFile) => Listing | undefined): Partial<Node> {
  const listing = listed(folder);
  if (!listing) return { isBranch: true };
  if ('problem' in listing) return { isBranch: true, problem: listing.problem };
  return {
    children: listing.entries.map((entry) => {
      const file = { id: folder.id, file: entry.file };
      const node = { id: nodeIdOf(file), name: entry.name, data: { id: folder.id, entry } };
      return entry.kind === 'folder' ? { ...node, ...folderOf(file, listed) } : node;
    }),
  };
}

export type Move = { pages: PageId[]; place: PagePlace } | { files: PageFile[]; into: PageFile };

/** What is asked for when rows are put somewhere, or nothing when they can't go there. Pages and files never mix */
export function moveOf(tree: PageTree, nodes: readonly Node[], { target, position }: TreePlace<Item>): Move | undefined {
  const pages = nodes.flatMap(({ data }) => ('page' in data ? data.page.id : []));
  const files = nodes.flatMap(({ data }) => ('entry' in data ? { id: data.id, file: data.entry.file } : []));
  if (files.length === 0) {
    const beside = target && 'page' in target.data ? target.data.page.id : undefined;
    if (target && !beside) return undefined;
    const place = { ...(beside && { target: beside }), position };
    return moveProblem(tree, pages, place) ? undefined : { pages, place };
  }
  const into = target && folderAt(target, position);
  if (pages.length > 0 || !into) return undefined;
  const isThere = files.every(({ id, file }) => id === into.id && parentOf(file) === into.file);
  return isThere ? undefined : { files, into };
}

/** Where something that isn't among the rows becomes a page when it is put there: wherever a page can be */
export function newPlaceOf(tree: PageTree, at: TreePlace<Item>): PagePlace | undefined {
  const asked = moveOf(tree, [], at);
  return asked && 'place' in asked ? asked.place : undefined;
}

/** The folder something is put in when it is put at a row. Files stand in it by name, whatever they were put beside */
function folderAt({ data }: Node, position: PagePlace['position']): PageFile | undefined {
  if ('page' in data) return data.page.path !== undefined && position === 'inside' ? { id: data.page.id, file: '' } : undefined;
  const { id, entry } = data;
  if (position !== 'inside') return { id, file: parentOf(entry.file) };
  return entry.kind === 'folder' ? { id, file: entry.file } : undefined;
}

export const parentOf = (file: string): string => file.slice(0, Math.max(file.lastIndexOf('/'), 0));
export const nameOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1);
