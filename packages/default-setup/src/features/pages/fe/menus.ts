// The menus of pages and of files on disk. A page has the same one wherever it is shown.
import {
  AppWindow,
  Check,
  CircleCheck,
  CirclePlus,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HardDrive,
  ListChecks,
  PencilLine,
  RefreshCw,
  Replace,
  RotateCcw,
  Settings2,
  SquareSlash,
  Star,
  StarOff,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-vue-next';
import type { MenuItem } from '@apackdev/ui/design/Menu';
import { formatCount } from '@apackdev/ui/format';
import type { PageChanges } from '../commands.ts';
import type { PageId } from '../entities.ts';
import { isTask, taskListOf, type PageEntry, type PagePlace } from '../tree.ts';
import { folderOf, type ListedFile } from './files.ts';
import type { Pages } from './pages.ts';

/** What can be made, and where it goes */
export function newItems({ add, linkFolder, importPages }: Pages, at?: PagePlace): MenuItem[] {
  return [
    { label: 'Page', icon: FileText, run: () => void add({}, at) },
    // One that is in nothing would be in no list
    ...(at?.target ? [{ label: 'Task', icon: CircleCheck, run: () => void add({ completed: false }, at) }] : []),
    { label: 'Task list', icon: ListChecks, run: () => void add({ type: 'tasklist' }, at) },
    { label: 'Slash command', icon: SquareSlash, run: () => void add({ type: 'command' }, at) },
    { separator: true },
    { label: 'Folder on disk…', icon: HardDrive, run: () => linkFolder(at) },
    { label: 'Import…', icon: Upload, run: () => importPages(at) },
  ];
}

const inside = (id: PageId): PagePlace => ({ target: id, position: 'inside' });

/** Whether pages are tasks, a list of them, or neither, and what makes one the other */
const KINDS: { label: string; is(page: PageEntry): boolean; changes: PageChanges }[] = [
  { label: 'Page', is: (page) => !page.type && !isTask(page), changes: { type: null, completed: null } },
  { label: 'Task', is: isTask, changes: { type: null, completed: false } },
  { label: 'Task list', is: ({ type }) => type === 'tasklist', changes: { type: 'tasklist', completed: null } },
  { label: 'Slash command', is: ({ type }) => type === 'command', changes: { type: 'command', completed: null } },
];

export interface PageMenuOptions {
  /** Edits its name where it is, where that can be done */
  rename?: () => void;
  /** A page that is open isn't opened again */
  isOpen?: boolean;
  /** Whether its pack ships it with another text than it has */
  isChanged?: boolean;
}

export function pageMenu(pages: Pages, page: PageEntry, { rename, isOpen = false, isChanged = false }: PageMenuOptions = {}): MenuItem[] {
  const { id } = page;
  const { tree, add, change, files, folders, open } = pages;
  const isFolder = page.path !== undefined;
  const hasTasks = page.type === 'tasklist' || tree.value.under(id).some(isTask);
  const isInList = isTask(page) && taskListOf(tree.value, id) !== undefined;

  const makes: MenuItem[] = isFolder
    ? [
        { label: 'New file', icon: FilePlus2, run: () => void files.addFile({ id, file: '' }) },
        { label: 'New folder', icon: FolderPlus, run: () => void files.addFolder({ id, file: '' }) },
        { separator: true },
        { label: 'Refresh', icon: RefreshCw, run: () => folders.refresh(id) },
        { label: 'Show in folder', icon: FolderOpen, run: () => files.show(page.path!) },
        { label: 'Copy path', icon: Copy, run: () => files.copyPath(page.path!) },
        { label: 'Locate folder…', icon: FolderSync, run: () => pages.relinkFolder(id) },
      ]
    : [
        hasTasks
          ? { label: 'New task', icon: CirclePlus, run: () => void add({ completed: false }, inside(id)) }
          : { label: 'New subpage', icon: CirclePlus, run: () => void add({}, inside(id)) },
        { label: 'Add to page', icon: FilePlus2, items: newItems(pages, inside(id)) },
      ];
  return [
    ...(isInList && !isOpen ? [{ label: 'Open as full page', icon: AppWindow, run: () => open(id, { alone: true }) }] : []),
    ...makes,
    { separator: true },
    ...(isTask(page)
      ? [
          page.completed
            ? { label: 'Mark as not done', icon: Undo2, run: () => void change(id, { completed: false }) }
            : { label: 'Mark as done', icon: Check, run: () => void change(id, { completed: true }) },
        ]
      : []),
    ...(hasTasks
      ? [
          page.hideCompleted
            ? { label: 'Show completed', icon: Eye, run: () => void change(id, { hideCompleted: false }) }
            : { label: 'Hide completed', icon: EyeOff, run: () => void change(id, { hideCompleted: true }) },
        ]
      : []),
    ...(rename ? [{ label: 'Rename', icon: PencilLine, run: rename }] : []),
    page.favorite
      ? { label: 'Remove from favorites', icon: StarOff, run: () => void change(id, { favorite: false }) }
      : { label: 'Add to favorites', icon: Star, run: () => void change(id, { favorite: true }) },
    ...(isFolder
      ? []
      : [
          {
            label: 'Turn into',
            icon: Replace,
            items: KINDS.map(({ label, is, changes }) => ({ label, checked: is(page), run: () => void change(id, changes) })),
          },
        ]),
    { separator: true },
    { label: 'Export…', icon: Download, run: () => pages.exportPages([id]) },
    { label: 'Copy ID', icon: Copy, run: () => void navigator.clipboard.writeText(id) },
    { separator: true },
    ...(isChanged ? [{ label: 'Reset…', icon: RotateCcw, danger: true, run: () => void pages.resetShipped(page) }] : []),
    { label: isFolder ? 'Remove from Pages' : 'Delete', icon: Trash2, danger: true, run: () => void pages.trash([id]) },
  ];
}

export interface ManyChosen {
  chosen: readonly PageEntry[];
  /** Files of folders on disk that are chosen too. All that can be done to one and to a page is to delete it */
  listed: readonly ListedFile[];
  remove(): void;
}

/** The menu of several rows at once */
export function manyMenu(pages: Pages, { chosen, listed, remove }: ManyChosen): MenuItem[] {
  if (listed.length > 0) {
    return [
      { heading: chosen.length > 0 ? `${chosen.length + listed.length} selected` : formatCount(listed.length, 'file') },
      { label: chosen.length > 0 ? 'Delete…' : 'Move to trash…', icon: Trash2, danger: true, run: remove },
    ];
  }
  const ids = chosen.map(({ id }) => id);
  const areFavorites = chosen.every(({ favorite }) => favorite);
  const tasks = chosen.filter(isTask).map(({ id }) => id);
  const areDone = chosen.every(({ completed }) => completed !== false);
  return [
    { heading: `${chosen.length} pages` },
    ...(tasks.length > 0
      ? [
          {
            label: areDone ? 'Mark as not done' : 'Mark as done',
            icon: areDone ? Undo2 : Check,
            run: () => void pages.changeAll(tasks, { completed: !areDone }),
          },
        ]
      : []),
    {
      label: areFavorites ? 'Remove from favorites' : 'Add to favorites',
      icon: areFavorites ? StarOff : Star,
      run: () => void pages.changeAll(ids, { favorite: !areFavorites }),
    },
    { label: 'Export…', icon: Download, run: () => pages.exportPages(ids) },
    { separator: true },
    { label: 'Delete', icon: Trash2, danger: true, run: remove },
  ];
}

export function fileMenu({ files }: Pages, file: ListedFile, rename?: () => void): MenuItem[] {
  const { entry } = file;
  const isFolder = entry.kind === 'folder';
  return [
    ...(isFolder
      ? [
          { label: 'New file', icon: FilePlus2, run: () => void files.addFile(folderOf(file)) },
          { label: 'New folder', icon: FolderPlus, run: () => void files.addFolder(folderOf(file)) },
          { separator: true as const },
        ]
      : []),
    ...(rename ? [{ label: 'Rename', icon: PencilLine, run: rename }] : []),
    { label: 'Show in folder', icon: FolderOpen, run: () => files.show(entry.path) },
    { label: 'Copy path', icon: Copy, run: () => files.copyPath(entry.path) },
    { separator: true },
    { label: 'Move to trash…', icon: Trash2, danger: true, run: () => void files.remove([file]) },
  ];
}

/** What can be made, and what can be done with all the pages: for a button, and for the space beside them */
export function allMenu(pages: Pages, changeTags: () => void): MenuItem[] {
  return [
    { heading: 'New' },
    ...newItems(pages),
    { separator: true },
    { label: 'Export all pages…', icon: Download, run: () => pages.exportPages() },
    { label: 'Manage tags…', icon: Settings2, run: changeTags },
    { separator: true },
    { label: 'Trash', icon: Trash2, run: () => pages.place.go('trash') },
  ];
}
