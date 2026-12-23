// What a tree of pages does with its rows. There are three: all of the pages, the tasks of a list, and the files of a
// folder on disk.
import type { Ref } from 'vue';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import type { TreeMove, TreePlace } from '@apackdev/ui/design/Tree';
import { fileMenu, manyMenu, pageMenu } from './menus.ts';
import { moveOf, type Item, type Node } from './nodes.ts';
import type { Pages } from './pages.ts';

export interface RowsOptions {
  /** The row whose name is being typed */
  renaming: Ref<string | null>;
  /** What is offered beside the rows */
  menu(): MenuItem[];
}

/** Rows as what they stand for */
const apart = (nodes: readonly Node[]) => ({
  chosen: nodes.flatMap(({ data }) => ('page' in data ? data.page : [])),
  listed: nodes.flatMap(({ data }) => ('entry' in data ? data : [])),
});

export function useRows(pages: Pages, { renaming, menu }: RowsOptions) {
  const { tree, files } = pages;

  function remove(gone: readonly Node[]) {
    const { chosen, listed } = apart(gone);
    if (chosen.length > 0) void pages.trash(chosen.map(({ id }) => id));
    if (listed.length > 0) void files.remove(listed);
  }

  return {
    remove,

    rename({ data }: Node, name: string) {
      if ('page' in data) void pages.change(data.page.id, { title: name });
      else void files.rename({ id: data.id, file: data.entry.file }, name);
    },

    problemWith: ({ data }: Node, name: string) =>
      'entry' in data && /[/\\]/.test(name) ? "The name of a file can't have a slash in it" : undefined,

    /** Whether it is a file, whose extension is no part of its name to whoever renames it */
    isFile: ({ data }: Node) => 'entry' in data && data.entry.kind !== 'folder',

    canMove: (moved: readonly Node[], to: TreePlace<Item>) => moveOf(tree.value, moved, to) !== undefined,
    move({ nodes: moved, ...to }: TreeMove<Item>) {
      const asked = moveOf(tree.value, moved, to);
      if (!asked) return;
      if ('files' in asked) void files.move(asked.files, asked.into);
      else void pages.move(asked.pages, asked.place);
    },

    menuOf(node: Node | undefined, nodes: readonly Node[]): MenuItem[] {
      if (!node) return menu();
      if (nodes.length > 1) return manyMenu(pages, { ...apart(nodes), remove: () => remove(nodes) });
      const rename = () => {
        renaming.value = node.id;
      };
      const { data } = node;
      return 'entry' in data ? fileMenu(pages, data, rename) : pageMenu(pages, data.page, { rename });
    },
  };
}
