// The explorer's part of the Code surface: the tree of its folder, and the files its tabs show, read, written, and read
// again once something else wrote them.
import { given } from '@apackdev/state';
import { state, type PackNet } from '#generated/state.ts';
import type { FileContent, FileInfo } from '#features/code/be/types.ts';
import type { QuickOpenResult } from '#features/code/fe/contract.ts';
import { isAtOrUnder } from '#features/code/fe/utils/file-paths.ts';

type CodeAsks = PackNet['systems']['code']['asks'];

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
  /** How many files have been opened, which numbers each opening in the order they were asked for */
  openings: number;
  /** The number of the newest opening that has arrived: one asked for before it does not take over from it */
  newestOpened: number;
  /** Of each open file, by its path, the newest version of it that is known: another one is what is waited for */
  versions: Record<string, string>;
}

/**
 * Why a file is read, which is what its tab does with it: `open` goes to it and keeps text nobody saved, `reload`
 * takes the disk's version over such text, `refresh` follows a change on disk where the tab is, and `restore` brings
 * back a tab of the last session.
 */
export type FileReadReason = 'open' | 'reload' | 'refresh' | 'restore';

type ReadInput = CodeAsks['readFile']['args'] & {
  reason: FileReadReason;
  editorMode?: 'richText' | 'plainText';
  /** Which opening this is (`openings`), for one that takes the front when it arrives */
  opening?: number;
};

/** `tab` is the tab whose text is being written, which a diff's is not named by the file's path */
type WriteInput = CodeAsks['writeFile']['args'] & { tab: string };

function emptyTreeState(baseDirectory: string): Omit<CodeExplorerData, 'openings' | 'newestOpened' | 'versions'> {
  return {
    baseDirectory,
    rootFiles: [],
    expandedDirs: {},
    dirContents: {},
    loadingDirs: {},
    selectedPaths: [],
    revealPath: null,
  };
}

export type CodeExplorerReport =
  | { type: 'EXPLORER_LOADING' }
  | { type: 'EXPLORER_LISTED' }
  /** `superseded` is an opening that arrived after one asked for later, which stays in front of it */
  | { type: 'EXPLORER_FILE_READ'; file: FileContent; reason: FileReadReason; editorMode?: 'richText' | 'plainText'; superseded?: true }
  /** Something wrote an open file, its own tab perhaps. It is read again, and `EXPLORER_FILE_READ` follows */
  | { type: 'EXPLORER_FILE_CHANGED'; path: string }
  /** `content` is what was written, which the tab may have moved on from */
  | { type: 'EXPLORER_FILE_SAVED'; tab: string; content: string }
  | { type: 'EXPLORER_FILE_SAVE_FAILED'; tab: string; message: string }
  /** A file or a folder is gone, and with a folder everything under it */
  | { type: 'EXPLORER_FILE_DELETED'; path: string }
  /** Files and folders are somewhere else, and with a folder everything under it */
  | { type: 'EXPLORER_FILES_MOVED'; moved: { from: string; to: string }[] }
  | { type: 'EXPLORER_ERROR'; message: string; notFoundPath?: string }
  | { type: 'EXPLORER_BASE_DIRECTORY_SET'; path: string }
  | { type: 'EXPLORER_QUICK_OPEN_RESULTS'; results: QuickOpenResult[] }
  | { type: 'EXPLORER_QUICK_OPEN_ERROR'; message: string };

export type CodeExplorerEvent =
  | { type: 'explorer.LIST_FILES'; path: string }
  | { type: 'explorer.CREATE_DIRECTORY'; path: string }
  | { type: 'explorer.DELETE_FILE'; path: string }
  | { type: 'explorer.RENAME_FILE'; oldPath: string; newPath: string }
  /** With `checkoutOf`, `path` is as git names it, from the top of the checkout that folder is in */
  | { type: 'explorer.OPEN_FILE'; path: string; checkoutOf?: string; editorMode?: 'richText' | 'plainText' }
  | { type: 'explorer.OPEN_FILES'; paths: string[] }
  | { type: 'explorer.RELOAD_FILE'; path: string }
  | { type: 'explorer.REFRESH_FILE'; path: string }
  | { type: 'explorer.WRITE_FILE'; tab: string; path: string; checkoutOf?: string; content: string }
  | { type: 'explorer.CLOSE_FILE'; path: string }
  /** Puts where a file is on disk on the clipboard, `path` and `checkoutOf` being as `explorer.OPEN_FILE` takes them */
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
    read: { readonly many: ReadInput };
    /** By the file's path, for as long as it is open: given the version that is known, and ended by another */
    change: { readonly each: string };
    write: { readonly many: WriteInput };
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

/** A file as quick open lists it, named from the folder it was found under */
function quickOpenResult(path: string, folder: string): QuickOpenResult {
  const relativePath = path.slice(folder.length).replace(/^[\\/]/, '');
  return { path, relativePath, name: relativePath.split(/[\\/]/).at(-1)! };
}

function reportFailure(
  failure: { kind: string; message: string; code?: string; path?: string },
  report: (event: CodeExplorerReport) => void,
): void {
  const notFoundPath = failure.kind === 'file' && failure.code === 'NOT_FOUND' && failure.path ? failure.path : undefined;
  report({ type: 'EXPLORER_ERROR', message: failure.message, ...(notFoundPath ? { notFoundPath } : {}) });
}

export const explorerState = state<CodeExplorerShape, CodeExplorerEvent>()({
  initial: 'idle',
  data: { ...emptyTreeState(''), openings: 0, newestOpened: 0, versions: {} },
  calls: ({ each, many }) => ({
    list: each('code', 'listFolder', {
      whenPending: 'restart',
      args: (path) => ({ path }),
      done: (outcome, { key: path, data, report }) => {
        const { [path]: _done, ...loadingDirs } = data.loadingDirs;
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return { data: { loadingDirs } };
        }
        report({ type: 'EXPLORER_LISTED' });
        return {
          data: {
            loadingDirs,
            dirContents: { ...data.dirContents, [path]: outcome.value },
            ...(path === data.baseDirectory && { rootFiles: outcome.value }),
          },
        };
      },
    }),
    read: many('code', 'readFile', {
      args: ({ path, checkoutOf }) => ({ path, ...(checkoutOf !== undefined && { checkoutOf }) }),
      done: (outcome, { input: { path, reason, editorMode, opening }, data, report, raise, call }) => {
        if (!outcome.ok) {
          // An open file that can't be read as it is now may be again once it has been written
          const version = data.versions[path];
          if (version !== undefined) call('change', path, version);
          reportFailure(outcome.failure, report);
          return;
        }
        const file = outcome.value;
        const superseded = opening !== undefined && opening < data.newestOpened;
        report({
          type: 'EXPLORER_FILE_READ',
          file,
          reason,
          ...(editorMode && { editorMode }),
          ...(superseded && { superseded }),
        });
        if (reason !== 'refresh' && !superseded) raise({ type: 'explorer.REVEAL_IN_TREE', path: file.path });
        call('change', file.path, file.version);
        return {
          data: {
            versions: { ...data.versions, [file.path]: file.version },
            ...(opening !== undefined && !superseded && { newestOpened: opening }),
          },
        };
      },
    }),
    change: each('code', 'waitForChange', {
      whenPending: 'restart',
      args: (path, version) => ({ path, version }),
      done: (outcome, { key: path, data, report, call }) => {
        // It ends without another version when the connection does, and is made again with the next one (`CODE_STARTED`)
        if (!outcome.ok) return;
        report({ type: 'EXPLORER_FILE_CHANGED', path });
        call('read', { path, reason: 'refresh' });
        return { data: { versions: { ...data.versions, [path]: outcome.value } } };
      },
    }),
    write: many('code', 'writeFile', {
      args: ({ path, checkoutOf, content }) => ({ path, content, ...(checkoutOf !== undefined && { checkoutOf }) }),
      done: (outcome, { input: { tab, content }, report }) => {
        if (outcome.ok) report({ type: 'EXPLORER_FILE_SAVED', tab, content });
        else report({ type: 'EXPLORER_FILE_SAVE_FAILED', tab, message: outcome.failure.message });
      },
    }),
    copyPath: many('code', 'resolvePath', {
      done: (outcome, { report }) => {
        if (outcome.ok) void window.electronAPI?.clipboard.writeText(outcome.value);
        else reportFailure(outcome.failure, report);
      },
    }),
    delete: many('code', 'deleteFile', {
      done: (outcome, { input: { path }, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        call('list', getParentDir(path));
        report({ type: 'EXPLORER_FILE_DELETED', path });
      },
    }),
    rename: many('code', 'renameFile', {
      done: (outcome, { input: { path, to }, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        for (const folder of new Set([path, to].map(getParentDir))) call('list', folder);
        report({ type: 'EXPLORER_FILES_MOVED', moved: [{ from: path, to }] });
      },
    }),
    createFolder: many('code', 'createFolder', {
      done: (outcome, { input: { path }, data, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const parentDir = getParentDir(path);
        call('list', parentDir);
        return { data: { expandedDirs: { ...data.expandedDirs, [parentDir]: true as const }, selectedPaths: [path] } };
      },
    }),
    move: many('code', 'moveFiles', {
      done: (outcome, { input: { folder }, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        for (const changed of new Set([folder, ...outcome.value.map(({ from }) => getParentDir(from))])) call('list', changed);
        report({ type: 'EXPLORER_FILES_MOVED', moved: outcome.value });
        return { data: { selectedPaths: [] } };
      },
    }),
    copy: many('code', 'copyFiles', {
      done: (outcome, { input: { folder }, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        call('list', folder);
        return { data: { selectedPaths: [] } };
      },
    }),
  }),
  on: {
    CODE_STARTED: ({ data: started }, { data, call }) => {
      const baseDirectory = started.baseDirectory ?? '';
      if (baseDirectory) call('list', baseDirectory);
      // A window that was connected before waits for its files again
      for (const [path, version] of Object.entries(data.versions)) call('change', path, version);
      return { data: emptyTreeState(baseDirectory) };
    },
    'explorer.REFRESH_TREE': (_event, { data: { baseDirectory, expandedDirs }, call }) => {
      if (!baseDirectory) return;
      const loadingDirs: Record<string, true> = { ...expandedDirs, [baseDirectory]: true };
      for (const folder of Object.keys(loadingDirs)) call('list', folder);
      return { data: { dirContents: {}, loadingDirs } };
    },
    'explorer.LIST_FILES': ({ path }, { call, report }) => {
      report({ type: 'EXPLORER_LOADING' });
      call('list', path);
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
    'explorer.OPEN_FILE': ({ path, checkoutOf, editorMode }, { data, call }) => {
      const opening = data.openings + 1;
      call('read', { path, checkoutOf, reason: 'open', editorMode, opening });
      return { data: { openings: opening } };
    },
    'explorer.OPEN_FILES': ({ paths }, { call }) => {
      for (const path of paths) {
        call('read', { path, reason: 'restore' });
      }
    },
    'explorer.RELOAD_FILE': ({ path }, { call }) => {
      call('read', { path, reason: 'reload' });
    },
    'explorer.REFRESH_FILE': ({ path }, { call }) => {
      call('read', { path, reason: 'refresh' });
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
    'explorer.WRITE_FILE': ({ tab, path, checkoutOf, content }, { call }) => {
      call('write', { tab, path, checkoutOf, content });
    },
    'explorer.COPY_PATH': ({ path, checkoutOf }, { call }) => {
      call('copyPath', { path, checkoutOf });
    },
    'explorer.CLOSE_FILE': ({ path }, { data, cancel }) => {
      cancel('change', path);
      const { [path]: _closed, ...versions } = data.versions;
      return { data: { versions } };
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
            if (outcome.ok) {
              report({ type: 'EXPLORER_QUICK_OPEN_RESULTS', results: outcome.value.map((path) => quickOpenResult(path, quickOpenDir)) });
            } else {
              report({ type: 'EXPLORER_QUICK_OPEN_ERROR', message: outcome.failure.message });
            }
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
