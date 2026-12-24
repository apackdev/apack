// The explorer's part of the Code surface: the tree of its folder, and what is done to the files and folders in it. What
// a file holds is with the tab it is open in (`fe/tabs/file.ts`).
import { given } from '@apackdev/state';
import { state, type PackNet } from '#generated/state.ts';
import type { FileInfo } from '#features/code/be/types.ts';
import { isAtOrUnder } from '#features/code/fe/utils/file-paths.ts';

type CodeAsks = PackNet['systems']['code']['asks'];

/** A file as quick open lists it, named from the folder it was found under */
export interface QuickOpenResult {
  path: string;
  relativePath: string;
  name: string;
}

/** Derive parent directory path from a file/folder path */
function getParentDir(filePath: string): string {
  const parts = filePath.split('/');
  parts.pop();
  return parts.join('/') || '/';
}

export interface CodeExplorerData {
  baseDirectory: string;
  rootFiles: FileInfo[];
  expandedDirs: Record<string, true>;
  dirContents: Record<string, FileInfo[]>;
  loadingDirs: Record<string, true>;
  selectedPaths: string[];
  revealPath: string | null;
  /** Why what was asked last was not done, until something else is */
  error: string | null;
}

function emptyTreeState(baseDirectory: string): CodeExplorerData {
  return {
    baseDirectory,
    rootFiles: [],
    expandedDirs: {},
    dirContents: {},
    loadingDirs: {},
    selectedPaths: [],
    revealPath: null,
    error: null,
  };
}

export type CodeExplorerReport =
  /** A file or a folder is gone, and with a folder everything under it */
  | { type: 'EXPLORER_FILE_DELETED'; path: string }
  /** Files and folders are somewhere else, and with a folder everything under it */
  | { type: 'EXPLORER_FILES_MOVED'; moved: { from: string; to: string }[] }
  | { type: 'EXPLORER_BASE_DIRECTORY_SET'; path: string }
  | { type: 'EXPLORER_QUICK_OPEN_RESULTS'; results: QuickOpenResult[] }
  | { type: 'EXPLORER_QUICK_OPEN_ERROR' };

export type CodeExplorerEvent =
  | { type: 'explorer.CREATE_DIRECTORY'; path: string }
  | { type: 'explorer.DELETE_FILE'; path: string }
  | { type: 'explorer.RENAME_FILE'; oldPath: string; newPath: string }
  /** Puts where a file is on disk on the clipboard. `path` is as git names it, from the top of the checkout `checkoutOf` is in */
  | { type: 'explorer.COPY_PATH'; path: string; checkoutOf: string }
  | { type: 'explorer.SET_BASE_DIRECTORY'; path: string }
  // Tree view events
  | { type: 'explorer.EXPAND_DIRECTORY'; path: string }
  | { type: 'explorer.COLLAPSE_DIRECTORY'; path: string }
  | { type: 'explorer.SELECT_ITEMS'; paths: string[] }
  | { type: 'explorer.MOVE_ITEMS'; sourcePaths: string[]; targetDir: string }
  // Quick open events
  | { type: 'explorer.QUICK_OPEN_SEARCH'; baseDirectory: string }
  | { type: 'explorer.CANCEL_QUICK_OPEN_SEARCH' }
  | { type: 'explorer.COPY_FILES'; sourcePaths: string[]; targetDir: string }
  // Reveal in tree
  | { type: 'explorer.REVEAL_IN_TREE'; path: string }
  | { type: 'explorer.CLEAR_REVEAL' }
  | { type: 'explorer.REFRESH_TREE' }
  // What the surface starts from, handed on by the surface
  | { type: 'CODE_STARTED'; data: { baseDirectory: string | null } };

type CodeExplorerShape = {
  data: CodeExplorerData;
  reports: CodeExplorerReport;
  calls: {
    list: 'each';
    copyPath: { readonly many: CodeAsks['resolvePath']['args'] };
    delete: { readonly many: CodeAsks['deleteFile']['args'] };
    rename: { readonly many: CodeAsks['renameFile']['args'] };
    createFolder: { readonly many: CodeAsks['createFolder']['args'] };
    move: { readonly many: CodeAsks['moveFiles']['args'] };
    copy: { readonly many: CodeAsks['copyFiles']['args'] };
  };
  states: {
    idle: {};
    findingFiles: {
      data: { quickOpenDir: string };
      calls: {
        findFiles: 'single';
      };
    };
  };
};

function quickOpenResult(path: string, folder: string): QuickOpenResult {
  const relativePath = path.slice(folder.length).replace(/^[\\/]/, '');
  return { path, relativePath, name: relativePath.split(/[\\/]/).at(-1)! };
}

export const explorerState = state<CodeExplorerShape, CodeExplorerEvent>()({
  initial: 'idle',
  data: emptyTreeState(''),
  calls: ({ each, many }) => ({
    list: each('code', 'listFolder', {
      whenPending: 'restart',
      args: (path) => ({ path }),
      done: (outcome, { key: path, data }) => {
        const { [path]: _done, ...loadingDirs } = data.loadingDirs;
        if (!outcome.ok) return { data: { loadingDirs, error: outcome.failure.message } };
        return {
          data: {
            loadingDirs,
            error: null,
            dirContents: { ...data.dirContents, [path]: outcome.value },
            ...(path === data.baseDirectory && { rootFiles: outcome.value }),
          },
        };
      },
    }),
    copyPath: many('code', 'resolvePath', {
      done: (outcome) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        void window.electronAPI?.clipboard.writeText(outcome.value);
      },
    }),
    delete: many('code', 'deleteFile', {
      done: (outcome, { input: { path }, call, report }) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        call('list', getParentDir(path));
        report({ type: 'EXPLORER_FILE_DELETED', path });
      },
    }),
    rename: many('code', 'renameFile', {
      done: (outcome, { input: { path, to }, call, report }) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        for (const folder of new Set([path, to].map(getParentDir))) call('list', folder);
        report({ type: 'EXPLORER_FILES_MOVED', moved: [{ from: path, to }] });
      },
    }),
    createFolder: many('code', 'createFolder', {
      done: (outcome, { input: { path }, data, call }) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        const parentDir = getParentDir(path);
        call('list', parentDir);
        return { data: { expandedDirs: { ...data.expandedDirs, [parentDir]: true as const }, selectedPaths: [path] } };
      },
    }),
    move: many('code', 'moveFiles', {
      done: (outcome, { input: { folder }, call, report }) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        for (const changed of new Set([folder, ...outcome.value.map(({ from }) => getParentDir(from))])) call('list', changed);
        report({ type: 'EXPLORER_FILES_MOVED', moved: outcome.value });
        return { data: { selectedPaths: [] } };
      },
    }),
    copy: many('code', 'copyFiles', {
      done: (outcome, { input: { folder }, call }) => {
        if (!outcome.ok) return { data: { error: outcome.failure.message } };
        call('list', folder);
        return { data: { selectedPaths: [] } };
      },
    }),
  }),
  on: {
    CODE_STARTED: ({ data: started }, { call }) => {
      const baseDirectory = started.baseDirectory ?? '';
      if (baseDirectory) call('list', baseDirectory);
      return { data: { ...emptyTreeState(baseDirectory), loadingDirs: baseDirectory ? { [baseDirectory]: true as const } : {} } };
    },
    'explorer.REFRESH_TREE': (_event, { data: { baseDirectory, expandedDirs }, call }) => {
      if (!baseDirectory) return;
      const loadingDirs: Record<string, true> = { ...expandedDirs, [baseDirectory]: true };
      for (const folder of Object.keys(loadingDirs)) call('list', folder);
      return { data: { dirContents: {}, loadingDirs } };
    },
    'explorer.DELETE_FILE': ({ path }, { call }) => {
      call('delete', { path });
    },
    'explorer.CREATE_DIRECTORY': ({ path }, { call }) => {
      call('createFolder', { path });
    },
    'explorer.RENAME_FILE': ({ oldPath, newPath }, { call }) => {
      call('rename', { path: oldPath, to: newPath });
    },
    'explorer.SET_BASE_DIRECTORY': ({ path }, { data, tell, report }) => {
      tell('code', { type: 'SET_BASE_DIRECTORY', path });
      // Only another folder is news for the windows, on which they list it: the tree of this one would stay empty
      if (path === data.baseDirectory) return;
      report({ type: 'EXPLORER_BASE_DIRECTORY_SET', path });
      return { data: emptyTreeState(path) };
    },
    'explorer.EXPAND_DIRECTORY': ({ path }, { data, call }) => {
      const expandedDirs: Record<string, true> = { ...data.expandedDirs, [path]: true };

      if (data.dirContents[path]) {
        return { data: { expandedDirs } };
      }

      call('list', path);
      return { data: { expandedDirs, loadingDirs: { ...data.loadingDirs, [path]: true as const } } };
    },
    'explorer.COLLAPSE_DIRECTORY': ({ path }, { data }) => {
      const { [path]: _collapsed, ...expandedDirs } = data.expandedDirs;
      return { data: { expandedDirs } };
    },
    'explorer.SELECT_ITEMS': ({ paths }) => ({ data: { selectedPaths: paths } }),
    'explorer.MOVE_ITEMS': ({ sourcePaths, targetDir }, { call }) => {
      call('move', { paths: sourcePaths, folder: targetDir });
    },
    'explorer.COPY_FILES': ({ sourcePaths, targetDir }, { call }) => {
      call('copy', { paths: sourcePaths, folder: targetDir });
    },
    'explorer.COPY_PATH': ({ path, checkoutOf }, { call }) => {
      call('copyPath', { path, checkoutOf });
    },
    // Entering `findingFiles` again stops the listing under way and starts this one
    'explorer.QUICK_OPEN_SEARCH': ({ baseDirectory }) => ({
      at: 'findingFiles',
      data: { quickOpenDir: baseDirectory },
    }),
    'explorer.REVEAL_IN_TREE': ({ path }, { data, call }) => {
      const { baseDirectory } = data;
      // What is outside the folder that is open, or opened with none, has no place in its tree
      if (!baseDirectory || !isAtOrUnder(path, baseDirectory)) return { data: { selectedPaths: [] } };

      const expandedDirs: Record<string, true> = { ...data.expandedDirs };
      const loadingDirs: Record<string, true> = { ...data.loadingDirs };
      for (let folder = getParentDir(path); isAtOrUnder(folder, baseDirectory); folder = getParentDir(folder)) {
        expandedDirs[folder] = true;
        if (!data.dirContents[folder]) {
          loadingDirs[folder] = true;
          call('list', folder);
        }
        if (folder === baseDirectory) break;
      }

      return {
        data: {
          expandedDirs,
          loadingDirs,
          selectedPaths: [path],
          revealPath: path,
        },
      };
    },
    'explorer.CLEAR_REVEAL': () => ({ data: { revealPath: null } }),
  },
  states: {
    idle: {},
    // Every file under a folder is being listed for quick open, for exactly as long as this state is
    findingFiles: {
      data: { quickOpenDir: given },
      calls: ({ single }) => ({
        findFiles: single('code', 'findFiles', {
          args: ({ quickOpenDir }) => ({ folder: quickOpenDir }),
          done: (outcome, { data: { quickOpenDir }, report }) => {
            if (!outcome.ok) {
              report({ type: 'EXPLORER_QUICK_OPEN_ERROR' });
              return { at: 'idle', data: { error: outcome.failure.message } };
            }
            report({ type: 'EXPLORER_QUICK_OPEN_RESULTS', results: outcome.value.map((path) => quickOpenResult(path, quickOpenDir)) });
            return { at: 'idle' };
          },
        }),
      }),
      run: ({ call }) => {
        call('findFiles');
      },
      on: {
        'explorer.CANCEL_QUICK_OPEN_SEARCH': () => ({ at: 'idle' }),
      },
    },
  },
});
