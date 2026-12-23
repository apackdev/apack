// The code system's contract: what it receives, what its own children send it, what it sends its surface,
// and its context. Its own module, not the feature's types barrel: `#generated/types` star-exports that,
// and one `Contract` per feature would collide there. Codegen reads this without running anything.
import type { ActionEntity, PromptEntity } from '@apackdev/sdk';
import type { BranchCheckout, GitStatusFile } from '@apackdev/git';
import type { GitDiff } from '#generated/types.ts';
import type {
  CodeConnectedData,
  CodeSystemContext,
  CodeSystemError,
  DirectoryContent,
  FileContent,
  GhPRComment,
  GhPullRequest,
  GhReviewThread,
  QuickOpenResult,
  SearchProgress,
  SearchResult,
} from './types.ts';
import type { GitHubApiFailure, PRListState } from './services/github-api.ts';
import type { FileChangeInfo } from './services/open-file-watcher.ts';
import type { GitHubAccount } from './services/github.ts';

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

// ── pull-request ─────────────────────────────────────────────────────────
/**
 * A pull request's details once GitHub has worked out whether it can merge.
 *
 * `fetchedAt` is when these details were read from GitHub, and the viewer keeps the newest per PR so a slow retry
 * cannot overwrite fresher data from a concurrent fetch.
 *
 * **A clock rather than a counter, because the two sides do not share a lifetime.** What this is compared against
 * lives in the renderer, which outlives the backend: anything reset by an API restart or a pack reload would read as
 * older there forever after, and every later answer would be dropped.
 */
export type PRDetails = { pr: GhPullRequest; comments: GhPRComment[]; fetchedAt: number };

/** Where a file's diff is asked of: the comparison it is in, and the file */
export type PRFileDiffWhere = { path: string; baseBranch: string; headBranch?: string; prNumber?: number };

/** A refusal of GitHub's, with the reason the panel acts on, as `pr.CHECK_GITHUB_ACCESS` answers it */
type GitHubRefused = { github: { reason: GitHubApiFailure } };

/** What a window asks of the pull requests, answered by the pull request child (`features/pull-request.ts`) */
export type PullRequestAsks = {
  /** `prNumber` reads the head from what GitHub keeps of that pull request, which outlives its branch */
  'pr.GET_BRANCH_DIFF': {
    args: { baseBranch?: string; headBranch?: string; prNumber?: number };
    answer: { files: GitStatusFile[]; baseBranch: string; headBranch?: string };
  };
  /**
   * `fetchMissing`: content a partial clone was not given is fetched for this diff, where it is otherwise refused as
   * `content-missing`, which is fetched only when the user asks
   */
  'pr.GET_BRANCH_FILE_DIFF': {
    args: PRFileDiffWhere & { fetchMissing?: boolean };
    answer: GitDiff & { baseBranch: string; headBranch?: string };
    refuses: { 'content-missing': PRFileDiffWhere };
  };
  /** A page of the pull requests in `state`, newest first, from `after` (the last page's `next`), by `query` where there is one; `next` is `null` on the last */
  'pr.LIST_PRS': {
    args: { state: PRListState; query?: string; after?: string };
    answer: { prs: GhPullRequest[]; next: string | null };
    refuses: GitHubRefused;
  };
  /** Checks out the pull request's head as a branch here: the branch it became, and what that did to a branch already there */
  'pr.CHECKOUT_PR': {
    args: { number: number };
    answer: { number: number; branch: string; checkout: BranchCheckout };
    refuses: GitHubRefused;
  };
  /** The pull request's details */
  'pr.SELECT_PR': { args: { number: number }; answer: PRDetails; refuses: GitHubRefused };
  'pr.CREATE_PR': {
    args: { title: string; body: string; base?: string; draft?: boolean };
    answer: { pr: GhPullRequest };
    refuses: GitHubRefused;
  };
  /**
   * `sha` is the head shown: GitHub merges nothing where the head has moved since (`head-moved`). A refused merge
   * carries the pull request read again, where it could be, so the panel shows what refused it
   */
  'pr.MERGE_PR': {
    args: { number: number; method?: 'merge' | 'squash' | 'rebase'; sha?: string };
    answer: { number: number };
    refuses: { github: { reason: GitHubApiFailure; details?: PRDetails } };
  };
  'pr.CLOSE_PR': { args: { number: number }; answer: { number: number }; refuses: GitHubRefused };
  /** `isDraft` is what it is now. Marked ready, its details once GitHub has worked out whether it can merge */
  'pr.TOGGLE_DRAFT': {
    args: { number: number; isDraft: boolean };
    answer: { number: number; isDraft: boolean; details?: PRDetails };
    refuses: GitHubRefused;
  };
  /** The current branch's own pull request, `null` where it has none */
  'pr.CHECK_BRANCH_PR': { answer: { pr: GhPullRequest | null }; refuses: GitHubRefused };
  /** Whether the app's GitHub sign-in can work with the pull requests of the repository the remote names: `ok`, or why not, with what to tell the user */
  'pr.CHECK_GITHUB_ACCESS': { answer: { access: 'ok' | GitHubApiFailure; message?: string } };
  /** A title and a body for a new pull request, from the branch's commits: empty where they cannot be read */
  'pr.GET_PR_AUTOFILL': { answer: { title: string; body: string } };
  /** The branch a new pull request is most likely against */
  'pr.GET_SMART_BASE_BRANCH': { answer: { branch: string } };
  /**
   * Deletes the pull request's branch on GitHub: refused for a fork's branch, and for one another open pull request
   * is from. Answered with the branch deleted, or one already gone
   */
  'pr.DELETE_BRANCH': { args: { number: number }; answer: { branch: string }; refuses: GitHubRefused };
  /** A base moved brings the details once GitHub has worked out whether it can merge */
  'pr.UPDATE_PR': {
    args: { number: number; title?: string; body?: string; base?: string };
    answer: { number: number; title?: string; body?: string; base?: string; details?: PRDetails };
    refuses: GitHubRefused;
  };
  'pr.CREATE_COMMENT': { args: { number: number; body: string }; answer: { number: number }; refuses: GitHubRefused };
  'pr.EDIT_COMMENT': { args: { commentId: number; body: string }; answer: { commentId: number }; refuses: GitHubRefused };
  'pr.DELETE_COMMENT': { args: { commentId: number }; answer: { commentId: number }; refuses: GitHubRefused };
  'pr.GET_COMMENTS': { args: { number: number }; answer: { number: number; comments: GhPRComment[] }; refuses: GitHubRefused };
  'pr.GET_REVIEW_THREADS': { args: { number: number }; answer: { threads: GhReviewThread[] }; refuses: GitHubRefused };
  'pr.REPLY_TO_THREAD': {
    args: { prNumber: number; commentId: number; body: string };
    answer: { prNumber: number };
    refuses: GitHubRefused;
  };
  'pr.RESOLVE_THREAD': { args: { threadId: string }; answer: { threadId: string }; refuses: GitHubRefused };
  'pr.UNRESOLVE_THREAD': { args: { threadId: string }; answer: { threadId: string }; refuses: GitHubRefused };
  'pr.EDIT_REVIEW_COMMENT': { args: { commentId: number; body: string }; answer: { commentId: number }; refuses: GitHubRefused };
  'pr.DELETE_REVIEW_COMMENT': { args: { commentId: number }; answer: { commentId: number }; refuses: GitHubRefused };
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

// ── github ─────────────────────────────────────────────────────────
export type IncomingGitHubEvents =
  /** Forgets the token. It stays valid at GitHub until the user revokes it there, which Settings says */
  | { type: 'github.SIGN_OUT' }
  /** The app's stored secrets changed (no values): the sign-in held is read again on its next use */
  | { type: 'SECRETS_CHANGED' };

export type OutgoingGitHubEvents =
  /** News for every window: the account the app is signed in as changed, or it signed out (`null`) */
  { type: 'github.ACCOUNT_CHANGED'; account: GitHubAccount | null };

/** What a window asks of the GitHub sign-in, answered by the github child (`features/github.ts`) */
export type GitHubAsks = {
  /** Who the app is signed in to GitHub as, from what it holds: GitHub is not asked */
  'github.GET_ACCOUNT': { answer: GitHubAccount | null };
  /**
   * Signs in. As it goes it tells whoever asked the code to type at `verificationUri`; it is answered with the
   * account once they approved it there, which every window hears too (`github.ACCOUNT_CHANGED`), or with why it
   * ended without one. Whoever asked ends it by no longer waiting
   */
  'github.SIGN_IN': {
    progress: { userCode: string; verificationUri: string; expiresAt: number };
    answer: GitHubAccount;
    refuses: { unconfigured: {}; denied: {}; expired: {}; cancelled: {} };
  };
};

// ── The system's own ─────────────────────────────────────────────────────────────────────────────

export type IncomingCodeEvents =
  | IncomingExplorerEvents
  | IncomingGitHubEvents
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
  | OutgoingGitHubEvents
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
export type CodeAsks = CodeSystemAsks & ExplorerAsks & SearchAsks & PullRequestAsks & ActionsAsks & PromptsAsks & GitHubAsks;

export type Contract = {
  context: CodeSystemContext;
  incoming: IncomingCodeEvents;
  outgoing: OutgoingCodeEvents;
  asks: CodeAsks;
};
