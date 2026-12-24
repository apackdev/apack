import {
  Copy,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  PencilLine,
  Play,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from 'lucide-vue-next';
import { useShell } from '@apackdev/sdk/fe';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { useSettings, useState } from '#generated/fe.ts';
import { useOpenFile } from '../../composables/useOpenFile.ts';
import { useProjectItems } from '../../composables/useProjectItems.ts';
import { isVideo } from '../../utils/file-icons.ts';
import { isAtOrUnder, lastNameOf, parentOf, pathFrom } from '../../utils/file-paths.ts';
import type { FileNode } from './nodes.ts';

const inGroups = (...groups: MenuItem[][]): MenuItem[] =>
  groups.filter(({ length }) => length > 0).flatMap((items, index) => (index === 0 ? items : [{ separator: true } as const, ...items]));

/** Without what is in a folder that is among them, which goes where that goes */
const outermost = (chosen: readonly FileNode[]): FileNode[] =>
  chosen.filter(({ id }) => !chosen.some((other) => other.id !== id && isAtOrUnder(id, other.id)));

export interface FileMenuOptions {
  /** What the tree shows */
  nodes(): readonly FileNode[];
  /** None of them is in another */
  remove(chosen: readonly FileNode[]): void;
}

/** The menu of what is chosen in the explorer, and of the space under its rows */
export function useFileMenu({ nodes, remove }: FileMenuOptions) {
  const { state: code, send: sendCode, child } = useState('code');
  const { state: explorer, send } = useState(() => child('explorer'));
  const { send: sendTerminal } = useState(() => child('terminal'));
  const { value: settings } = useSettings('code');
  const { itemsFor } = useProjectItems();
  const openFile = useOpenFile();
  const shell = useShell();

  const copy = (paths: readonly string[]) => void window.electronAPI?.clipboard.writeText(paths.join('\n'));

  function foldersShown(among: readonly FileNode[]): string[] {
    const open = explorer.value?.data.openFolders ?? [];
    return among
      .filter(({ data }) => data.type === 'directory')
      .flatMap(({ id, children = [] }) => [id, ...(open.includes(id) ? foldersShown(children) : [])]);
  }

  /** The ways to another folder, as dragging has them: none of these, none that is in one of them, nor the one that all are in */
  function movesOf(paths: readonly string[]): MenuItem[] {
    const { baseDirectory } = code.value.data;
    const items = [baseDirectory, ...foldersShown(nodes())]
      .filter((folder) => !paths.some((path) => isAtOrUnder(folder, path)) && !paths.every((path) => parentOf(path) === folder))
      .map((folder) => ({
        label: folder === baseDirectory ? lastNameOf(folder) : pathFrom(baseDirectory, folder),
        icon: Folder,
        run: () => send({ type: 'explorer.MOVE_ITEMS', sourcePaths: [...paths], targetDir: folder }),
      }));
    return items.length > 0 ? [{ label: 'Move to', icon: FolderInput, items }] : [];
  }

  const newFolderIn = (folder: string): MenuItem => ({
    label: 'New folder',
    icon: FolderPlus,
    run: () => send({ type: 'explorer.CREATE_FOLDER', folder }),
  });

  /** In a tab of the main area, which is shown again when the chat has its place */
  function openTerminal(cwd: string) {
    shell.restoreChat();
    sendTerminal({ type: 'terminal.CREATE', cwd, target: 'tab' });
  }

  const forFolder = (path: string): MenuItem[] => [
    newFolderIn(path),
    { label: 'Open terminal here', icon: Terminal, run: () => openTerminal(path) },
    { label: 'Search in folder', icon: Search, run: () => sendCode({ type: 'SEARCH_IN_FOLDER', folder: path }) },
  ];

  /** The other ways to open a file than the one a press on it takes */
  function forFile(path: string): MenuItem[] {
    if (isVideo(path)) {
      return [{ label: 'Open in video player', icon: Play, run: () => void window.electronAPI?.shell.openPath(path) }];
    }
    if (!path.toLowerCase().endsWith('.md')) return [];
    const [label, editorMode] = settings.value?.mdEditorDefault
      ? (['Open as plain text', 'plainText'] as const)
      : (['Open as rich text', 'richText'] as const);
    return [{ label, icon: FileText, run: () => openFile(path, { editorMode }) }];
  }

  return function menuOf(node: FileNode | undefined, chosen: readonly FileNode[]): MenuItem[] {
    const { baseDirectory } = code.value.data;
    if (!node) {
      return [newFolderIn(baseDirectory), { label: 'Refresh', icon: RefreshCw, run: () => send({ type: 'explorer.REFRESH_TREE' }) }];
    }
    const paths = chosen.map(({ id }) => id);
    const whole = outermost(chosen);
    const isOne = paths.length === 1;
    const [path] = paths;
    const isFolder = node.data.type === 'directory';
    const opens = isFolder ? forFolder(path) : forFile(path);
    return inGroups(
      isOne ? opens : [],
      [
        isOne
          ? { label: 'Rename', icon: PencilLine, run: () => send({ type: 'explorer.EDIT_NAME', path }) }
          : { heading: `${paths.length} selected` },
        ...movesOf(whole.map(({ id }) => id)),
      ],
      [
        { label: isOne ? 'Copy path' : 'Copy paths', icon: Copy, run: () => copy(paths) },
        {
          label: isOne ? 'Copy relative path' : 'Copy relative paths',
          icon: Copy,
          run: () => copy(paths.map((one) => pathFrom(baseDirectory, one))),
        },
        ...(isOne ? [{ label: 'Show in folder', icon: FolderOpen, run: () => void window.electronAPI?.shell.showItemInFolder(path) }] : []),
      ],
      isOne && isFolder ? itemsFor(path) : [],
      [{ label: 'Delete…', icon: Trash2, danger: true, run: () => remove(whole) }],
    );
  };
}
