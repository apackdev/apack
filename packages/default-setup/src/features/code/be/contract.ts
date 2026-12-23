// The code system's contract: what it receives, what its own children send it, what it sends its surface,
// and its context. Its own module, not the feature's types barrel: `#generated/types` star-exports that,
// and one `Contract` per feature would collide there. Codegen reads this without running anything.
import type { ActionEntity, PromptEntity } from '@apackdev/sdk';
import type {
  CodeConnectedData,
  CodeSystemContext,
  CodeSystemError,
  DirectoryContent,
  FileContent,
  QuickOpenResult,
  SearchProgress,
  SearchResult,
} from './types.ts';
import type { FileChangeInfo } from './services/open-file-watcher.ts';

// ── The child actors' events ─────────────────────────────────────────────────────────────────────
// They live here rather than beside each child because this module is the contract leaf: codegen reads it as a
// declared type, and `#generated/events` imports it — so anything it reaches must not import `#generated/events`
// back, which every child does for `broadcast`. Each child imports its own two from here.
// ── explorer ─────────────────────────────────────────────────────────
export type IncomingExplorerEvents =
  /** The editor stopped showing the file: a change to it on disk is no one's to hear of */
  { type: 'explorer.CLOSE_FILE'; path: string };

export type OutgoingExplorerEvents =
  /** A file open in an editor changed on disk: news for every window, which each reads again if it shows the file */
  { type: 'explorer.FILE_CHANGED_EXTERNALLY'; data: FileChangeInfo };

/** A file operation refused: `code` says why, and `path` where, as the filesystem service names them */
type FileFailure = { file: Omit<CodeSystemError, 'message'> };

/** What a window asks the explorer, answered by the code system's explorer child (`explorerSystem`) over its folder */
export type ExplorerAsks = {
  'explorer.LIST_FILES': { args: { path: string }; answer: DirectoryContent; refuses: FileFailure };
  /**
   * A file's content for an editor, which is watched from then on until the editor closes it (`explorer.CLOSE_FILE`).
   * With `checkoutOf`, `path` is as git names it: from the top of the checkout that folder is in
   */
  'explorer.READ_FILE': { args: { path: string; checkoutOf?: string }; answer: FileContent; refuses: FileFailure };
  /** Where on disk a file is that git names: `path` from the top of the checkout the folder `checkoutOf` is in */
  'explorer.RESOLVE_PATH': { args: { path: string; checkoutOf: string }; answer: { path: string }; refuses: FileFailure };
  /** Answers with where the file is. With `checkoutOf`, as `explorer.READ_FILE` takes it, the file has to be there */
  'explorer.WRITE_FILE': { args: { path: string; content: string; checkoutOf?: string }; answer: { path: string }; refuses: FileFailure };
  'explorer.DELETE_FILE': { args: { path: string }; answer: { path: string }; refuses: FileFailure };
  'explorer.RENAME_FILE': {
    args: { oldPath: string; newPath: string };
    answer: { oldPath: string; newPath: string };
    refuses: FileFailure;
  };
  'explorer.CREATE_DIRECTORY': { args: { path: string }; answer: { path: string }; refuses: FileFailure };
  /** Every file under a folder, for quick open */
  'explorer.QUICK_OPEN_SEARCH': { args: { baseDirectory: string }; answer: QuickOpenResult[]; refuses: FileFailure };
  /** Moves all of them or refuses; `movedPaths` is where each of the answer's `sourcePaths` is now, which leaves out what moved with its folder */
  'explorer.MOVE_FILES': {
    args: { sourcePaths: string[]; targetDir: string };
    answer: { sourcePaths: string[]; targetDir: string; movedPaths: string[] };
    refuses: FileFailure;
  };
  'explorer.COPY_FILES': {
    args: { sourcePaths: string[]; targetDir: string };
    answer: { targetDir: string; copiedPaths: string[] };
    refuses: FileFailure;
  };
};

// ── search ─────────────────────────────────────────────────────────
/** What a window asks the search, answered by the code system's search child (`searchSystem`) */
export type SearchAsks = {
  /**
   * Tells whoever asked how far it is and each file's matches as they are found, and answers once the search ends:
   * `complete` unless it stopped at the most one search finds. Whoever asked stops it by no longer waiting: a search
   * panel that starts another, or cancels
   */
  'search.SEARCH_FILES': {
    args: {
      query: string;
      path: string;
      includePattern?: string;
      excludePattern?: string;
      caseSensitive?: boolean;
      wholeWord?: boolean;
      useRegex?: boolean;
    };
    progress: { progress: SearchProgress } | { result: SearchResult };
    answer: { complete: boolean };
    refuses: { 'not-ready': {} };
  };
};

// ── actions ─────────────────────────────────────────────────────────

/** What a window asks of an action's code, answered by the code system's actions child (`actionsSystem`) */
export type ActionsAsks = {
  /** The action, with its code to edit in a tab */
  'codeActions.OPEN_ACTION': {
    args: { actionId: string };
    answer: ActionEntity & { actionFnContent?: string };
    refuses: { 'not-found': {} };
  };
  /** Saves the tab's code into the action, answered with the action as it is now */
  'codeActions.SAVE_ACTION': { args: { actionId: string; actionFn: string }; answer: ActionEntity; refuses: { 'not-found': {} } };
};

// ── prompts ─────────────────────────────────────────────────────────

/** What a window asks of a prompt's template, answered by the code system's prompts child (`promptsSystem`) */
export type PromptsAsks = {
  /** The prompt, with its template to edit in a tab */
  'codePrompts.OPEN_PROMPT': {
    args: { promptId: string };
    answer: PromptEntity & { templateFnContent?: string };
    refuses: { 'not-found': {} };
  };
  /** Saves the tab's template into the prompt, answered with the prompt as it is now */
  'codePrompts.SAVE_PROMPT': { args: { promptId: string; templateFn: string }; answer: PromptEntity; refuses: { 'not-found': {} } };
};

// ── The system's own ─────────────────────────────────────────────────────────────────────────────

export type IncomingCodeEvents =
  | IncomingExplorerEvents
  | { type: 'SET_BASE_DIRECTORY'; path: string; fromUserNavigation?: boolean; fromPicker?: boolean }
  /** Works in a repository under the folder the user opened: it becomes the base directory, and that folder is still what the repository picker lists */
  | { type: 'SELECT_REPOSITORY'; path: string }
  /** Settings → Providers: resolve a CLI and store where it was found, in this feature's own settings */
  | { type: 'TEST_CLI_PROVIDER'; provider: string }
  /**
   * Something may have changed on disk that no file event reported: a terminal command finished, an agent's turn
   * ended, or, `by` one, a window gained focus. The repository and the open files are read again, and what differs is
   * announced as it would have been
   */
  | { type: 'CHECK_FOR_EXTERNAL_CHANGES'; by?: 'window' }
  /** The repository changed: whatever moved it, a checkout, a pull or a discard, may have written files that are open in an editor */
  | { type: 'OPEN_FILES_MAY_HAVE_CHANGED' };

export type OutgoingCodeEvents =
  | OutgoingExplorerEvents
  /**
   * The code surface's directory moved, for every window, which all show the one directory: each asks again for what
   * it starts from and for what its panels show. News, with no listing on it.
   */
  | { type: 'BASE_DIRECTORY_CHANGED'; baseDirectory: string }
  /** What testing a CLI found, for the Settings view that asked (the host declares its surface takes it) */
  | { type: 'CLI_TEST_RESULT'; provider: string; success: boolean; error?: string; resolvedPath?: string };

/** What a window asks the code system itself */
export type CodeSystemAsks = {
  /** What a window's code surface starts from: the directory and the settings. Its panels ask for what they show */
  GET_CODE_START: { answer: CodeConnectedData };
};

/**
 * Every ask the code system answers. A child's asks are named for it (`explorer.*`), which is the panel that takes
 * their answers; the system answers them all, each child's handlers beside that child's machine
 */
export type CodeAsks = CodeSystemAsks & ExplorerAsks & SearchAsks & ActionsAsks & PromptsAsks;

export type Contract = {
  context: CodeSystemContext;
  incoming: IncomingCodeEvents;
  outgoing: OutgoingCodeEvents;
  asks: CodeAsks;
};
