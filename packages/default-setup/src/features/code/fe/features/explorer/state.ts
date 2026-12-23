import { given } from '@apackdev/state';
import { state, type PackNet } from '#generated/state.ts';
import type { FileContent as BeFileContent, QuickOpenResult } from '#features/code/be/types.ts';

type CodeAsks = PackNet['systems']['code']['asks'];

// File types
export interface FileInfo {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size?: number;
  modifiedAt?: Date;
  extension?: string;
}

export interface DirectoryContent {
  path: string;
  files: FileInfo[];
}

export interface FileContent {
  path: string;
  content: string;
  encoding: string;
}

// File watching types
export interface FileChangeInfo {
  path: string;
  modifiedAt: Date;
  changeType: 'add' | 'change' | 'unlink';
}

export type { QuickOpenResult };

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
}

/**
 * Why a file is read, which is what its tab does with it: `open` goes to it and keeps text nobody saved, `reload`
 * takes the disk's version over such text, `refresh` follows a change on disk where the tab is, and `restore` brings
 * back a tab of the last session.
 */
export type FileReadReason = 'open' | 'reload' | 'refresh' | 'restore';

type ReadInput = CodeAsks['explorer.READ_FILE']['args'] & {
  reason: FileReadReason;
  editorMode?: 'richText' | 'plainText';
  /** Which opening this is (`openings`), for one that takes the front when it arrives */
  opening?: number;
};

/** `tab` is the tab whose text is being written, which a diff's is not named by the file's path */
type WriteInput = CodeAsks['explorer.WRITE_FILE']['args'] & { tab: string };

function emptyTreeState(baseDirectory: string): Omit<CodeExplorerData, 'openings' | 'newestOpened'> {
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
  | { type: 'EXPLORER_FILE_READ'; file: BeFileContent; reason: FileReadReason; editorMode?: 'richText' | 'plainText'; superseded?: true }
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
    list: { readonly each: CodeAsks['explorer.LIST_FILES']['args'] };
    read: { readonly many: ReadInput };
    write: { readonly many: WriteInput };
    copyPath: { readonly many: CodeAsks['explorer.RESOLVE_PATH']['args'] };
    delete: { readonly many: CodeAsks['explorer.DELETE_FILE']['args'] };
    rename: { readonly many: CodeAsks['explorer.RENAME_FILE']['args'] };
    mkdir: { readonly many: CodeAsks['explorer.CREATE_DIRECTORY']['args'] };
    move: { readonly many: CodeAsks['explorer.MOVE_FILES']['args'] };
    copy: { readonly many: CodeAsks['explorer.COPY_FILES']['args'] };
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

function reportFailure(
  failure: { kind: string; message: string; code?: string; path?: string },
  report: (event: CodeExplorerReport) => void,
): void {
  const notFoundPath = failure.kind === 'file' && failure.code === 'NOT_FOUND' && failure.path ? failure.path : undefined;
  report({ type: 'EXPLORER_ERROR', message: failure.message, ...(notFoundPath ? { notFoundPath } : {}) });
}

export const explorerState = state<CodeExplorerShape, CodeExplorerEvent>()({
  initial: 'idle',
  data: { ...emptyTreeState(''), openings: 0, newestOpened: 0 },
  calls: ({ each, many }) => ({
    list: each('code', 'explorer.LIST_FILES', {
      args: (_key, input) => input,
      done: (outcome, { key, data, report }) => {
        const { [key]: _done, ...loadingDirs } = data.loadingDirs;

        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return { data: { loadingDirs } };
        }

        const listed = outcome.value;
        report({ type: 'EXPLORER_LISTED' });

        if (listed.path === data.baseDirectory) {
          return {
            data: {
              rootFiles: listed.files,
              dirContents: { ...data.dirContents, [listed.path]: listed.files },
              loadingDirs,
            },
          };
        }
        return {
          data: {
            dirContents: { ...data.dirContents, [listed.path]: listed.files },
            loadingDirs,
          },
        };
      },
    }),
    read: many('code', 'explorer.READ_FILE', {
      args: ({ path, checkoutOf }) => ({ path, ...(checkoutOf !== undefined && { checkoutOf }) }),
      done: (outcome, { input: { reason, editorMode, opening }, data, report, raise }) => {
        if (!outcome.ok) {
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
        if (opening !== undefined && !superseded) return { data: { newestOpened: opening } };
      },
    }),
    write: many('code', 'explorer.WRITE_FILE', {
      args: ({ path, checkoutOf, content }) => ({ path, content, ...(checkoutOf !== undefined && { checkoutOf }) }),
      done: (outcome, { input: { tab, content }, report }) => {
        if (outcome.ok) report({ type: 'EXPLORER_FILE_SAVED', tab, content });
        else report({ type: 'EXPLORER_FILE_SAVE_FAILED', tab, message: outcome.failure.message });
      },
    }),
    copyPath: many('code', 'explorer.RESOLVE_PATH', {
      done: (outcome, { report }) => {
        if (outcome.ok) void window.electronAPI?.clipboard.writeText(outcome.value.path);
        else reportFailure(outcome.failure, report);
      },
    }),
    delete: many('code', 'explorer.DELETE_FILE', {
      done: (outcome, { cancel, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const parentDir = getParentDir(outcome.value.path);
        cancel('list', parentDir);
        call('list', parentDir, { path: parentDir });
        report({ type: 'EXPLORER_FILE_DELETED', path: outcome.value.path });
      },
    }),
    rename: many('code', 'explorer.RENAME_FILE', {
      done: (outcome, { cancel, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const { oldPath, newPath } = outcome.value;
        const parentDir = getParentDir(oldPath);
        cancel('list', parentDir);
        call('list', parentDir, { path: parentDir });
        const newParentDir = getParentDir(newPath);
        if (newParentDir !== parentDir) {
          cancel('list', newParentDir);
          call('list', newParentDir, { path: newParentDir });
        }
        report({ type: 'EXPLORER_FILES_MOVED', moved: [{ from: oldPath, to: newPath }] });
      },
    }),
    mkdir: many('code', 'explorer.CREATE_DIRECTORY', {
      done: (outcome, { data, cancel, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const parentDir = getParentDir(outcome.value.path);
        cancel('list', parentDir);
        call('list', parentDir, { path: parentDir });
        return {
          data: {
            expandedDirs: { ...data.expandedDirs, [parentDir]: true as const },
            selectedPaths: [outcome.value.path],
          },
        };
      },
    }),
    move: many('code', 'explorer.MOVE_FILES', {
      done: (outcome, { cancel, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const moved = outcome.value;
        cancel('list', moved.targetDir);
        call('list', moved.targetDir, { path: moved.targetDir });
        const sourceParentDirs = new Set(moved.sourcePaths.map(getParentDir));
        for (const dir of sourceParentDirs) {
          cancel('list', dir);
          call('list', dir, { path: dir });
        }
        report({ type: 'EXPLORER_FILES_MOVED', moved: moved.sourcePaths.map((from, index) => ({ from, to: moved.movedPaths[index]! })) });
        return { data: { selectedPaths: [] } };
      },
    }),
    copy: many('code', 'explorer.COPY_FILES', {
      done: (outcome, { cancel, call, report }) => {
        if (!outcome.ok) {
          reportFailure(outcome.failure, report);
          return;
        }
        const targetDir = outcome.value.targetDir;
        cancel('list', targetDir);
        call('list', targetDir, { path: targetDir });
        return { data: { selectedPaths: [] } };
      },
    }),
  }),
  on: {
    CODE_STARTED: ({ data: started }, { cancel, call }) => {
      const baseDirectory = started.baseDirectory ?? '';
      if (baseDirectory) {
        cancel('list', baseDirectory);
        call('list', baseDirectory, { path: baseDirectory });
      }
      return { data: emptyTreeState(baseDirectory) };
    },
    'explorer.REFRESH_TREE': (_event, { data, cancel, call }) => {
      const baseDirectory = data.baseDirectory;
      if (!baseDirectory) return;

      cancel('list', baseDirectory);
      call('list', baseDirectory, { path: baseDirectory });

      for (const dir of Object.keys(data.expandedDirs)) {
        if (dir !== baseDirectory) {
          cancel('list', dir);
          call('list', dir, { path: dir });
        }
      }

      const loadingDirs: Record<string, true> = { ...data.expandedDirs, [baseDirectory]: true };

      return {
        data: {
          dirContents: {},
          loadingDirs,
        },
      };
    },
    'explorer.LIST_FILES': ({ path }, { cancel, call, report }) => {
      report({ type: 'EXPLORER_LOADING' });
      cancel('list', path);
      call('list', path, { path });
    },
    'explorer.DELETE_FILE': ({ path }, { call }) => {
      call('delete', { path });
    },
    'explorer.CREATE_DIRECTORY': ({ path }, { call }) => {
      call('mkdir', { path });
    },
    'explorer.RENAME_FILE': ({ oldPath, newPath }, { call }) => {
      call('rename', { oldPath, newPath });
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
    'explorer.EXPAND_DIRECTORY': ({ path }, { data, cancel, call }) => {
      const expandedDirs: Record<string, true> = { ...data.expandedDirs, [path]: true };

      if (data.dirContents[path]) {
        return { data: { expandedDirs } };
      }

      const loadingDirs: Record<string, true> = { ...data.loadingDirs, [path]: true };
      cancel('list', path);
      call('list', path, { path });

      return { data: { expandedDirs, loadingDirs } };
    },
    'explorer.COLLAPSE_DIRECTORY': ({ path }, { data }) => {
      const { [path]: _collapsed, ...expandedDirs } = data.expandedDirs;
      return { data: { expandedDirs } };
    },
    'explorer.SELECT_ITEMS': ({ paths }) => ({ data: { selectedPaths: paths } }),
    'explorer.MOVE_ITEMS': ({ sourcePaths, targetDir }, { call }) => {
      call('move', { sourcePaths, targetDir });
    },
    'explorer.COPY_FILES': ({ sourcePaths, targetDir }, { call }) => {
      call('copy', { sourcePaths, targetDir });
    },
    'explorer.WRITE_FILE': ({ tab, path, checkoutOf, content }, { call }) => {
      call('write', { tab, path, checkoutOf, content });
    },
    'explorer.COPY_PATH': ({ path, checkoutOf }, { call }) => {
      call('copyPath', { path, checkoutOf });
    },
    'explorer.CLOSE_FILE': ({ path }, { tell }) => {
      tell('code', { type: 'explorer.CLOSE_FILE', path });
    },
    // Entering `findingFiles` again stops the listing under way and starts this one
    'explorer.QUICK_OPEN_SEARCH': ({ baseDirectory }) => ({
      at: 'findingFiles',
      data: { quickOpenDir: baseDirectory },
    }),
    'explorer.REVEAL_IN_TREE': ({ path }, { data, cancel, call }) => {
      const baseDirectory = data.baseDirectory;

      const ancestors: string[] = [];
      let current = getParentDir(path);
      while (current.length >= baseDirectory.length && current !== '') {
        ancestors.push(current);
        if (current === baseDirectory) break;
        current = getParentDir(current);
      }

      const expandedDirs: Record<string, true> = { ...data.expandedDirs };
      const loadingDirs: Record<string, true> = { ...data.loadingDirs };

      for (const dir of ancestors) {
        expandedDirs[dir] = true;
        if (!data.dirContents[dir]) {
          loadingDirs[dir] = true;
          cancel('list', dir);
          call('list', dir, { path: dir });
        }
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
        findFiles: single('code', 'explorer.QUICK_OPEN_SEARCH', {
          args: (data) => ({ baseDirectory: data.quickOpenDir }),
          done: (outcome, { report }) => {
            if (outcome.ok) {
              report({ type: 'EXPLORER_QUICK_OPEN_RESULTS', results: outcome.value });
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
