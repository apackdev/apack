// The files a comparison came to, as a tree: those of a folder under it, the folders first.
import type { GitStatusFile } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import type { TreeNode } from '@apackdev/ui/design/Tree';

/** A file that differs, or a folder with how many of them are in it, at any depth */
export type Changed = { path: string; file: Read<GitStatusFile> } | { path: string; count: number };

export const isFile = (changed: Changed): changed is Extract<Changed, { file: unknown }> => 'file' in changed;

/** `idOf` names a file's row; a folder's is its path with a slash at its end, which no file's ends with */
export function fileNodes(files: readonly Read<GitStatusFile>[], idOf: (path: string) => string, folder = ''): TreeNode<Changed>[] {
  const here: TreeNode<Changed>[] = [];
  const inside = new Map<string, Read<GitStatusFile>[]>();
  for (const file of files) {
    const [name, ...rest] = file.path.slice(folder.length).split('/');
    if (rest.length === 0) here.push({ id: idOf(file.path), name: name!, data: { path: file.path, file } });
    else inside.set(name!, [...(inside.get(name!) ?? []), file]);
  }
  const byName = (a: TreeNode<Changed>, b: TreeNode<Changed>) => a.name.localeCompare(b.name);
  const folders = [...inside].map(([name, held]): TreeNode<Changed> => {
    const id = `${folder}${name}/`;
    return { id, name, data: { path: id.slice(0, -1), count: held.length }, children: fileNodes(held, idOf, id) };
  });
  return [...folders.toSorted(byName), ...here.toSorted(byName)];
}

/** The ids of its folders, at any depth */
export const foldersOf = (nodes: readonly TreeNode<Changed>[]): string[] =>
  nodes.flatMap(({ id, children }) => (children ? [id, ...foldersOf(children)] : []));
