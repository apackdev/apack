// The explorer's part of the Code surface: the tree of the folder that is open, and what is done to the files and folders
// in it. What a file holds is with the tab it is open in (`fe/tabs/file.ts`).
import type { RepositoryChange } from '@apackdev/git';
import type { Read } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';
import { formatCount } from '@apackdev/ui/format';
import { state, type PackNet } from '#generated/fe.ts';
import type { FileInfo } from '#features/code/be/types.ts';
import { foldersAbove, isAtOrUnder, lastNameOf, movedPath, parentOf } from '../../utils/file-paths.ts';

type CodeAsks = PackNet['systems']['code']['asks'];

/** What is in a folder. Of one that was read and can't be any more, both: what there was, and why it isn't read again */
export interface FolderListing {
  files?: FileInfo[];
  problem?: string;
}

export interface CodeExplorerData {
  baseDirectory: string;
  /** The folders whose files the tree shows, the one that is open in Code among them. Each is read as it comes to be one of these */
  openFolders: string[];
  /** What is in each folder that was read, by its path */
  listings: Record<string, FolderListing>;
  selectedPaths: string[];
  /** The one whose name is being typed */
  renamingPath: string | null;
  /** The one that is still to be brought into view */
  revealPath: string | null;
}

const emptyTree = (baseDirectory: string): CodeExplorerData => ({
  baseDirectory,
  openFolders: baseDirectory ? [baseDirectory] : [],
  listings: {},
  selectedPaths: [],
  renamingPath: null,
  revealPath: null,
});

export type CodeExplorerReport =
  /** A file or a folder is gone, and with a folder everything under it */
  | { type: 'EXPLORER_FILE_DELETED'; path: string }
  /** Files and folders are somewhere else, and with a folder everything under it */
  | { type: 'EXPLORER_FILES_MOVED'; moved: { from: string; to: string }[] }
  | { type: 'EXPLORER_BASE_DIRECTORY_SET'; path: string };

export type CodeExplorerEvent =
  /** Makes a folder in a folder, whose name is typed next */
  | { type: 'explorer.CREATE_FOLDER'; folder: string }
  | { type: 'explorer.DELETE_FILE'; path: string }
  | { type: 'explorer.RENAME_FILE'; oldPath: string; newPath: string }
  | { type: 'explorer.MOVE_ITEMS'; sourcePaths: string[]; targetDir: string }
  | { type: 'explorer.COPY_FILES'; sourcePaths: string[]; targetDir: string }
  /** Puts where a file is on disk on the clipboard. `path` is as git names it, from the top of the checkout `checkoutOf` is in */
  | { type: 'explorer.COPY_PATH'; path: string; checkoutOf: string }
  | { type: 'explorer.SET_BASE_DIRECTORY'; path: string }
  // The tree
  | { type: 'explorer.SET_OPEN_FOLDERS'; folders: string[] }
  | { type: 'explorer.SELECT_ITEMS'; paths: string[] }
  | { type: 'explorer.EDIT_NAME'; path: string | null }
  | { type: 'explorer.REVEAL_IN_TREE'; path: string }
  | { type: 'explorer.CLEAR_REVEAL' }
  /** Reads the open folders again, whose files other programs change too */
  | { type: 'explorer.REFRESH_TREE' }
  /** The tree is on the screen, or no longer is */
  | { type: 'explorer.SHOWN' }
  | { type: 'explorer.HIDDEN' }
  // What the surface starts from, and what it is told of the repository, handed on by the surface
  | { type: 'CODE_STARTED'; data: { baseDirectory: string | null } }
  | { type: 'repository.CHANGED'; changed: RepositoryChange };

type CodeExplorerShape = {
  data: CodeExplorerData;
  reports: CodeExplorerReport;
  loads: { list: 'each' };
  calls: {
    copyPath: { readonly many: CodeAsks['resolvePath']['args'] };
    delete: { readonly many: CodeAsks['deleteFile']['args'] };
    rename: { readonly many: CodeAsks['renameFile']['args'] };
    createFolder: { readonly many: CodeAsks['createFolder']['args'] };
    move: { readonly many: CodeAsks['moveFiles']['args'] };
    copy: { readonly many: CodeAsks['copyFiles']['args'] };
  };
  /** What other programs change is followed for as long as somebody looks, and read once somebody does again */
  states: { hidden: {}; shown: {} };
};

type Tree = Read<CodeExplorerData>;

/** Whether something is in the folder that is open, and so has a place in the tree */
const isInTree = ({ baseDirectory }: Tree, path: string): boolean =>
  baseDirectory !== '' && path !== baseDirectory && isAtOrUnder(path, baseDirectory);

/** The tree once files and folders are somewhere else, or nowhere: what is in a folder goes where that goes */
function relocated({ openFolders, listings, selectedPaths, renamingPath }: Tree, placeOf: (path: string) => string | undefined) {
  const placesOf = (paths: readonly string[]) => paths.flatMap((path) => placeOf(path) ?? []);
  const filesOf = (files: Read<FileInfo[]>, folder: string): Read<FileInfo>[] =>
    files.flatMap((file) => {
      const path = placeOf(file.path);
      if (path === file.path) return file;
      // In another folder it is shown once that was read
      return path !== undefined && parentOf(path) === folder ? { ...file, path, name: lastNameOf(path) } : [];
    });
  return {
    openFolders: placesOf(openFolders),
    selectedPaths: placesOf(selectedPaths),
    renamingPath: renamingPath === null ? null : (placeOf(renamingPath) ?? null),
    listings: Object.fromEntries(
      Object.entries(listings).flatMap(([folder, { files, ...listing }]) => {
        const place = placeOf(folder);
        return place === undefined ? [] : [[place, { ...listing, ...(files && { files: filesOf(files, place) }) }]];
      }),
    ),
  };
}

/** The tree with what a folder was found to hold. What is gone from it is neither open nor selected any more */
function withListing(tree: Tree, folder: string, found: readonly Read<FileInfo>[]) {
  const { files: before = [], problem } = tree.listings[folder] ?? {};
  const gone = new Map(before.map((file) => [file.path, file]));
  // One that is as it was stays the very one it was, by which its row is known not to have changed
  const files = found.map((file) => {
    const known = gone.get(file.path);
    if (known?.type !== file.type) return file;
    gone.delete(file.path);
    return known;
  });
  if (
    tree.listings[folder]?.files
    && problem === undefined
    && files.length === before.length
    && files.every((file, i) => file === before[i])
  )
    return;
  const rest = relocated(tree, (path) => ([...gone.keys()].some((one) => isAtOrUnder(path, one)) ? undefined : path));
  return { ...rest, listings: { ...rest.listings, [folder]: { files } } };
}

/** The tree with something in it selected, the folders it is in open, and it to be brought into view */
const showing = (tree: Tree, path: string) => ({
  openFolders: [...new Set([...tree.openFolders, ...foldersAbove(path, tree.baseDirectory)])],
  selectedPaths: [path],
  revealPath: path,
});

/** Whether files may have come or gone. Of a folder it knows nothing of, git says only that something in it is another */
const mayHaveMovedFiles = ({ status, diffs, files }: RepositoryChange): boolean =>
  status || (diffs && (files?.some((path) => path.endsWith('/')) ?? true));

const failed = (what: string, { message }: { readonly message: string }): void => {
  notify({ kind: 'error', title: `Couldn't ${what}`, text: message });
};
const spokenOf = (paths: readonly string[]): string =>
  paths.length === 1 ? `“${lastNameOf(paths[0])}”` : formatCount(paths.length, 'item');

export const explorerState = state<CodeExplorerShape, CodeExplorerEvent>()({
  data: emptyTree(''),
  loads: (load) => ({
    list: load('code', 'listFolder', {
      each: 'openFolders',
      args: (path) => ({ path }),
      done: (outcome, { key: folder, data, tell }) => {
        if (outcome.ok) {
          // It looks for the next change in a repository only while somebody asks after each
          if (folder === data.baseDirectory) tell('sourceControl', { type: 'STATUS_ASKED', directory: folder });
          const tree = withListing(data, folder, outcome.value);
          return tree && { data: tree };
        }
        const known = data.listings[folder];
        // A window that is cut off reads them again once it is back, and shows what there was until then
        if (known?.files && outcome.failure.kind !== 'file') return;
        return { data: { listings: { ...data.listings, [folder]: { ...known, problem: outcome.failure.message } } } };
      },
    }),
  }),
  calls: ({ many }) => ({
    copyPath: many('code', 'resolvePath', {
      done: (outcome) => {
        if (outcome.ok) void window.electronAPI?.clipboard.writeText(outcome.value);
        else failed('copy the path', outcome.failure);
      },
    }),
    createFolder: many('code', 'createFolder', {
      done: (outcome, { input: { folder }, data, reload }) => {
        if (!outcome.ok) return failed(`create a folder in ${spokenOf([folder])}`, outcome.failure);
        // Another folder may be open by now
        if (!isInTree(data, outcome.value)) return;
        reload('list');
        return { data: { ...showing(data, outcome.value), renamingPath: outcome.value } };
      },
    }),
    delete: many('code', 'deleteFile', {
      done: (outcome, { input: { path }, data, report, reload }) => {
        if (outcome.ok) {
          report({ type: 'EXPLORER_FILE_DELETED', path });
          return { data: relocated(data, (other) => (isAtOrUnder(other, path) ? undefined : other)) };
        }
        failed(`delete ${spokenOf([path])}`, outcome.failure);
        // Some of what was in a folder may be gone
        reload('list');
      },
    }),
    rename: many('code', 'renameFile', {
      done: (outcome, { input: { path, to }, data, report, reload }) => {
        if (!outcome.ok) return failed(`rename ${spokenOf([path])}`, outcome.failure);
        const moved = [{ from: path, to }];
        report({ type: 'EXPLORER_FILES_MOVED', moved });
        // It has another place among the others now
        reload('list');
        return { data: relocated(data, (other) => movedPath(other, moved)) };
      },
    }),
    move: many('code', 'moveFiles', {
      done: (outcome, { input: { paths }, data, report, reload }) => {
        if (!outcome.ok) return failed(`move ${spokenOf(paths)}`, outcome.failure);
        report({ type: 'EXPLORER_FILES_MOVED', moved: outcome.value });
        reload('list');
        return { data: { ...relocated(data, (path) => movedPath(path, outcome.value)), selectedPaths: [] } };
      },
    }),
    copy: many('code', 'copyFiles', {
      done: (outcome, { input: { paths }, reload }) => {
        if (!outcome.ok) failed(`copy ${spokenOf(paths)}`, outcome.failure);
        // Of several, those before the one that failed are there
        reload('list');
      },
    }),
  }),
  on: {
    CODE_STARTED: ({ data: started }, { data, reload }) => {
      const baseDirectory = started.baseDirectory ?? '';
      if (baseDirectory !== data.baseDirectory) return { data: emptyTree(baseDirectory) };
      // The window was away: the tree is as it was left, over what is in it now
      reload('list');
    },
    'explorer.SET_BASE_DIRECTORY': ({ path }, { data, tell, report }) => {
      tell('code', { type: 'SET_BASE_DIRECTORY', path });
      if (path === data.baseDirectory) return;
      report({ type: 'EXPLORER_BASE_DIRECTORY_SET', path });
      return { data: emptyTree(path) };
    },
    'explorer.REFRESH_TREE': (_event, { reload }) => {
      reload('list');
    },
    'explorer.CREATE_FOLDER': ({ folder }, { call }) => {
      call('createFolder', { folder, name: 'New folder' });
    },
    'explorer.DELETE_FILE': ({ path }, { call }) => {
      call('delete', { path });
    },
    'explorer.RENAME_FILE': ({ oldPath, newPath }, { call }) => {
      call('rename', { path: oldPath, to: newPath });
    },
    'explorer.MOVE_ITEMS': ({ sourcePaths, targetDir }, { call }) => {
      call('move', { paths: sourcePaths, folder: targetDir });
    },
    'explorer.COPY_FILES': ({ sourcePaths, targetDir }, { call }) => {
      call('copy', { paths: sourcePaths, folder: targetDir });
    },
    'explorer.COPY_PATH': ({ path, checkoutOf }, { call }) => {
      call('copyPath', { path, checkoutOf });
    },
    'explorer.SET_OPEN_FOLDERS': ({ folders }) => ({ data: { openFolders: folders } }),
    'explorer.SELECT_ITEMS': ({ paths }) => ({ data: { selectedPaths: paths, revealPath: null } }),
    'explorer.EDIT_NAME': ({ path }) => ({ data: { renamingPath: path } }),
    'explorer.REVEAL_IN_TREE': ({ path }, { data, reload }) => {
      if (!isInTree(data, path)) return { data: { selectedPaths: [], revealPath: null } };
      for (const one of [path, ...foldersAbove(path, data.baseDirectory)]) {
        const folder = parentOf(one);
        // Made since the folder was read
        if (data.openFolders.includes(folder) && data.listings[folder]?.files?.every((file) => file.path !== one)) reload('list', folder);
      }
      return { data: showing(data, path) };
    },
    'explorer.CLEAR_REVEAL': () => ({ data: { revealPath: null } }),
  },
  initial: 'hidden',
  states: {
    hidden: {
      on: {
        'explorer.SHOWN': (_event, { reload }) => {
          reload('list');
          return { at: 'shown' };
        },
      },
    },
    shown: {
      on: {
        'explorer.HIDDEN': () => ({ at: 'hidden', data: { renamingPath: null } }),
        'repository.CHANGED': ({ changed }, { reload }) => {
          if (mayHaveMovedFiles(changed)) reload('list');
        },
      },
    },
  },
});
