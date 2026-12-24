// The rows of the explorer's tree, made of what was read of its folders
import type { Read } from '@apackdev/state';
import { isEqual } from '@apackdev/sdk/utils/pure';
import type { TreeNode } from '@apackdev/ui/design/Tree';
import type { FileInfo } from '#features/code/be/types.ts';
import { iconOfFile } from '../../utils/file-icons.ts';
import type { FolderListing } from './state.ts';

export type FileNode = TreeNode<Read<FileInfo>>;

/** A tree of files as it is now, and the file whose tab is in front, which its row says */
export interface ReadTree {
  readonly listings: Readonly<Record<string, Read<FolderListing>>>;
  readonly inFront: string | undefined;
}

/**
 * Makes the nodes of what is in a folder, and of all that is known to be under it. A file that is as it was the last time,
 * with all that is under it, is the very node it was: its row isn't drawn again for a change somewhere else.
 */
export function createNodes(): (folder: string, tree: ReadTree) => FileNode[] | undefined {
  const last = new WeakMap<Read<FileInfo>, FileNode>();

  return function nodesIn(folder, tree) {
    return tree.listings[folder]?.files?.map((file) => {
      const { path, name, type } = file;
      const node: FileNode = {
        id: path,
        name,
        isCurrent: path === tree.inFront,
        data: file,
        ...(type === 'directory'
          ? { isBranch: true, children: nodesIn(path, tree), problem: tree.listings[path]?.problem }
          : { icon: iconOfFile(name) }),
      };
      const before = last.get(file);
      if (isEqual(before, node)) return before!;
      last.set(file, node);
      return node;
    });
  };
}
