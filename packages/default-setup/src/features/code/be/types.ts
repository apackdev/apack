import type { SignInHelp } from './services/sign-in.ts';
import type { Held } from '@apackdev/sdk/define';
import type { settings } from '../settings.ts';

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
  size?: number;
  isBinary?: boolean;
  isVideo?: boolean;
}

export interface CodeSystemError {
  code: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'INVALID_PATH' | 'IO_ERROR' | 'FILE_TOO_LARGE' | 'SEARCH_ERROR';
  message: string;
  path?: string;
}

export interface SearchOptions {
  query: string;
  path: string;
  includePattern?: string;
  excludePattern?: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  useRegex?: boolean;
}

/** A line the text was found in */
export interface SearchMatch {
  line: number;
  /** Where in the line the first of them starts, counted from 1 as an editor counts columns */
  column: number;
  /** The line, or of a long one the part around the first of them */
  lineText: string;
  /** Each place in `lineText` the text was found, in the order they stand there */
  ranges: Array<{ start: number; end: number }>;
}

export interface SearchResult {
  path: string;
  matches: SearchMatch[];
}

export interface SearchProgress {
  filesSearched: number;
  totalFiles: number;
  currentFile?: string;
}

// Git types
export interface GitStatusFile {
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'copied' | 'typechange' | 'unmerged';
  staged: boolean;
  originalPath?: string; // For renames and copies
  score?: number; // Rename/copy similarity score (0-100)
  /** For an unmerged file: what each side did to it, which is what there is to settle */
  conflict?: ConflictKind;
  /** An untracked folder, listed as one row: git tracks nothing in it. Its path ends with `/` */
  isDirectory?: boolean;
  /** For a submodule's row, how it differs: on another commit, files it tracks changed, files it does not track */
  submodule?: { commit: boolean; modified: boolean; untracked: boolean };
  /** The file's name is not text, so it is listed and nothing can be done to it here (`name-not-text`) */
  nameNotText?: true;
}

/**
 * How the two sides being brought together disagree about a file. `us` is the side the checkout was on and
 * `them` the one coming in, as git names them.
 */
export const CONFLICT_KINDS = [
  'both-modified',
  'both-added',
  'both-deleted',
  'added-by-us',
  'added-by-them',
  'deleted-by-us',
  'deleted-by-them',
] as const;
export type ConflictKind = (typeof CONFLICT_KINDS)[number];

/** What git can be in the middle of in a checkout, each of which ends when it is carried on with or given up */
export const OPERATION_KINDS = ['merge', 'rebase', 'cherry-pick', 'revert'] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];

/** What git is in the middle of in a checkout */
export interface RepositoryOperation {
  kind: OperationKind;
  /** What is merged in, rebased onto, picked or reverted, as a person would name it: a branch where one is known, else a short commit */
  subject: string;
  /** The branch a rebase is replaying, where it is replaying one */
  branch?: string;
  /** A rebase's place among the commits it replays, counted from one */
  step?: number;
  steps?: number;
}

/** What can be done with what git is in the middle of: carry on once its conflicts are settled, leave out the commit a rebase stopped at, or give it up */
export const OPERATION_MOVES = ['continue', 'skip', 'abort'] as const;
export type OperationMove = (typeof OPERATION_MOVES)[number];

/**
 * The parts of a repository a window shows, each read and refreshed on its own: its changed files with the branch
 * and its distance from upstream; the two sides of each changed file, which a diff of it shows; which branch is
 * checked out, the commit it is on and every branch and tag, which a log and a pull request are read from; its
 * stashes; its worktrees.
 */
export const REPOSITORY_PARTS = ['status', 'diffs', 'history', 'stashes', 'worktrees', 'refs'] as const;
export type RepositoryPart = (typeof REPOSITORY_PARTS)[number];

/** Which parts of a repository differ from when it was last checked */
export type RepositoryChange = Record<RepositoryPart, boolean> & {
  /** The changed files whose diff differs, when they are few enough to name: without it, any of them may */
  files?: string[];
};

/** The two sides of one file's change, which an editor shows side by side */
/** How far along git is with a command that talks to a remote or writes many files */
export interface GitProgress {
  /** What git is doing, in its own words: `Writing objects`, `Receiving objects`, `Updating files` */
  stage: string;
  /** How much of that is done, from 0 to 100 */
  percent: number;
}

/** The commands whose progress the window that asked for one is told: a push, a pull, a checkout, a submodule update */
export type ProgressDuring = 'push' | 'pull' | 'checkout' | 'submodule';

/** One piece of a file's change, as git cuts it */
export interface DiffHunk {
  /** What names this piece when it is staged or unstaged: the same for as long as git cuts the same piece */
  id: string;
  /** Where it begins on the left side of the diff, and how many lines of that side it covers */
  oldStart: number;
  oldLines: number;
  /** The same on the right side */
  newStart: number;
  newLines: number;
  /** The piece as text, to show: its header and its lines. Git is handed the piece by its `id`, never this */
  patch: string;
}

export interface GitDiff {
  path: string;
  staged: boolean;
  originalContent?: string;
  modifiedContent?: string;
  isImage?: boolean;
  /** The pieces of the change that can be staged, or unstaged, one at a time: none for a file that is not plainly modified */
  hunks?: DiffHunk[];
  /**
   * For a conflicted file, its three sides as the index holds them: the version both started from, ours and
   * theirs, each `null` where that side has no such file. Absent for a file that is not text
   */
  conflict?: { base: string | null; ours: string | null; theirs: string | null };
}

/** What a discard kept of what it removed, which can be put back for as long as git keeps it */
export interface DiscardKept {
  /** Names what was kept, to put it back. Absent when nothing was: every file was too large, or there was none */
  id?: string;
  /** The paths removed without a copy, each too large to keep one of: from the top of the checkout */
  notKept: string[];
}

/** What putting a discard back did, by path from the top of the checkout */
export interface DiscardRestored {
  restored: string[];
  /** Changed or made again since the discard, and left as they are */
  left: string[];
}

export interface StashEntry {
  index: number;
  ref: string;
  message: string;
  date: string;
}

export interface WorktreeEntry {
  path: string;
  head: string;
  branch: string;
  isBare: boolean;
  isCurrent: boolean;
  isMain: boolean;
  isLocked: boolean;
  lockedReason?: string;
}

/**
 * One trailer at the end of a commit message — `Co-authored-by: A <a@example.com>` — as git reads it: its key as
 * written, and its value with any lines that continue it unfolded into one
 */
export interface CommitTrailer {
  key: string;
  value: string;
}

export interface CommitLogEntry {
  hash: string;
  shortHash: string;
  subject: string;
  body: string;
  authorName: string;
  authorEmail: string;
  date: string;
  refs: string;
}

// GitHub PR types
/**
 * What checking out a pull request did to its branch: made it at the head (`created`), found it there (`current`),
 * moved it forward to it (`fast-forwarded`), or checked it out where it was, since it has commits the head lacks
 * (`kept`). The engine's `BranchCheckout`, which the backend hands on as this
 */
export type PRBranchCheckout = 'created' | 'current' | 'fast-forwarded' | 'kept';

export interface GhPullRequest {
  number: number;
  title: string;
  /** The description as shown: an image GitHub hosts for its users at the signed address a window can load */
  body: string;
  /** The description as written, which an edit starts from: `body` where nothing in it was rewritten for showing */
  rawBody?: string;
  headRefName: string;
  baseRefName: string;
  /** Whether the head is a branch of another repository, a fork's, rather than of the one the pull request is on */
  isCrossRepository?: boolean;
  /** The head commit, which a merge names so that one of a head moved since is refused */
  headRefOid?: string;
  /**
   * Whether the head is a branch of the repository the checkout's remote names — of this repository, or of the fork
   * the checkout is a clone of — which is what checking it out and deleting it go by
   */
  headInRemote?: boolean;
  /**
   * The other open pull requests from the same head, where the backend read them (with a pull request's details,
   * and the branch's own): what keeps the branch from being offered for deletion
   */
  openFromSameHead?: number[];
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  url: string;
  isDraft: boolean;
  author: { login: string };
  createdAt: string;
  updatedAt: string;
  commits?: { oid: string; messageHeadline: string; committedDate: string }[];
  // Mergeability — populated by detail / branch-PR fetches, not by the light list fetch.
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus?: 'BEHIND' | 'BLOCKED' | 'CLEAN' | 'DIRTY' | 'DRAFT' | 'HAS_HOOKS' | 'UNKNOWN' | 'UNSTABLE';
  reviewDecision?: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null;
  statusCheckRollup?: Array<{
    name?: string;
    status?: string; // QUEUED | IN_PROGRESS | COMPLETED | PENDING
    conclusion?: string; // SUCCESS | FAILURE | NEUTRAL | CANCELLED | SKIPPED | TIMED_OUT | ACTION_REQUIRED | STALE
    // GitHub's commit-status API, which GitHub still answers beside the checks API: a check from a status-only
    // integration has `state` and no `status`/`conclusion`. Not our legacy — theirs, and live (MergeButtonTooltip)
    state?: string; // SUCCESS | PENDING | FAILURE | ERROR
  }>;
}

export interface GhPRComment {
  id: string;
  /** The comment as shown: an image GitHub hosts for its users at the signed address a window can load */
  body: string;
  /** The comment as written, which an edit starts from: `body` where nothing in it was rewritten for showing */
  rawBody?: string;
  author: { login: string };
  createdAt: string;
  url: string;
  viewerDidAuthor: boolean;
}

export interface GhReviewThread {
  id: string;
  isResolved: boolean;
  isOutdated: boolean;
  path: string;
  line: number | null;
  startLine?: number | null;
  originalLine?: number | null;
  originalStartLine?: number | null;
  diffSide?: 'LEFT' | 'RIGHT' | null;
  startDiffSide?: 'LEFT' | 'RIGHT' | null;
  subjectType?: 'LINE' | 'FILE' | null;
  diffHunk?: string | null;
  comments: GhReviewComment[];
}

export interface GhReviewComment {
  id: string;
  databaseId: number;
  body: string;
  author: { login: string };
  createdAt: string;
  viewerDidAuthor: boolean;
  path?: string | null;
  line?: number | null;
  startLine?: number | null;
  originalLine?: number | null;
  originalStartLine?: number | null;
  diffHunk?: string | null;
}

export interface QuickOpenResult {
  path: string;
  relativePath: string;
  name: string;
  type: 'file' | 'directory';
  extension?: string;
  score?: number;
}

export interface TerminalScript {
  id: string;
  label: string;
  command: string;
}

// Settings types
export type CodeSettings = Held<typeof settings>;

export type CodeConnectedData = {
  baseDirectory: string | null;
  settings?: CodeSettings;
};

/** How many lines a changed file adds and removes, as git counts them, staged or not: none for a file that is not text */
export interface LineCount {
  path: string;
  staged: boolean;
  added: number;
  removed: number;
  binary: boolean;
}

/** A file a stash or a commit changed, with its count */
export interface ChangedFile {
  path: string;
  status: 'added' | 'deleted' | 'modified' | 'renamed' | 'copied' | 'typechange';
  originalPath?: string;
  added: number;
  removed: number;
  binary: boolean;
}

/** A commit as the panel's history draws it: with every parent, and the refs that point at it */
export interface HistoryCommit {
  hash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  date: string;
  subject: string;
  refs: string[];
}

/** How a local branch stands against the branch it follows */
export interface BranchStandingOf {
  upstream?: string;
  /** Its upstream is gone from the remote's last fetched branches */
  upstreamGone?: boolean;
  ahead: number;
  behind: number;
}

/** Who last changed one line of a file, as `git blame` answers it */
export interface BlameLine {
  line: number;
  commit: string;
  author: string;
  authorEmail: string;
  date: string;
  summary: string;
  originalLine: number;
  originalPath: string;
}

/** What the panel does to one commit of the history: give it a new message, fold it into the one before it, or drop it */
export type RewriteAction = 'reword' | 'squash' | 'drop';

/** What the panel can begin: merging a branch in, replaying what is checked out onto one, or picking a commit onto it */
export type StartableOperation = 'merge' | 'rebase' | 'cherry-pick';

/**
 * A whole status took longer than its budget, and git's own file monitor or its untracked cache is off, either of
 * which would make it faster
 */
export interface SlowStatus {
  ms: number;
  budgetMs: number;
  fileMonitor: boolean;
  untrackedCache: boolean;
  /** Whether git has a file monitor of its own on this system, which turning the speed-ups on would turn on */
  fileMonitorAvailable: boolean;
}

/** What merging a branch into what is checked out would do: a pull's, before it is made */
export type MergePreview = { kind: 'up-to-date' | 'fast-forward' | 'clean' | 'unknown' } | { kind: 'conflicts'; files: string[] };

/** A repository found under the folder the user opened, as the panel's picker lists it */
export interface RepositoryUnder {
  path: string;
  /** From the folder the user opened: empty for its own */
  relative: string;
  kind: 'top' | 'nested' | 'submodule' | 'worktree';
}

export interface CodeSystemContext {
  baseDirectory: string | null;
  /**
   * The default directory the settings named when this system last heard them. The settings arrive whenever any of
   * the code settings change, the browsed `baseDirectory` included, so only a new default moves the explorer.
   */
  defaultBaseDirectory: string | null;
  /**
   * The folder the user opened, which the repository picker lists the repositories under: the base directory, until
   * the picker moves it into one of them
   */
  openedDirectory: string | null;
  gitRepository: RepositoryHandle | null;
  gitWatcher: WatcherHandle | null;
  githubRuntime: string | null;
}

declare const gitHandle: unique symbol;
/**
 * The checkout's repository, as the system's context holds it. The context is part of the pack's published
 * contract, which names no type of the git engine's, so it is an opaque serializable handle id there: the
 * feature's own code resolves it through `repositoryOf` (`be/services/app-git-repository.ts`).
 */
export type RepositoryHandle = string & { readonly [gitHandle]: 'repository' };
/** The repository's watcher, held as an opaque serializable handle id (`watcherOf`) */
export type WatcherHandle = string & { readonly [gitHandle]: 'watcher' };

/** Why a git command failed, where what it printed says: the git engine's codes, as the contract names them */
export const GIT_ERROR_CODES = [
  'locked',
  'authentication',
  'permission',
  'remote-unreachable',
  'non-fast-forward',
  'diverged',
  'conflict',
  'local-changes',
  'unknown-ref',
  'not-a-repository',
  'aborted',
  'git-not-found',
  'developer-tools-missing',
  'git-too-old',
  'unsafe-ownership',
  'signing-failed',
  'unrelated-histories',
  'nothing-to-commit',
  'branch-exists',
  'detached-head',
  'no-remote',
  'host-refused',
  'untrusted',
  'content-missing',
  'published',
  'hook-refused',
  'name-not-text',
  'moved-since',
  'nothing-to-undo',
  'no-longer-kept',
  'no-upstream',
  'stale-hunk',
  'output-too-large',
] as const;
export type GitErrorCode = (typeof GIT_ERROR_CODES)[number];

export type { SignInHelp };

/** One thing a repository would have git run: a setting of its own that is not known to run nothing, or a hook it holds */
export type TrustAsk = { kind: 'setting'; key: string; value: string; file: string } | { kind: 'hook'; name: string; file: string };

/** What a repository asks to be trusted for, and what names it where trust is remembered */
export interface TrustRequest {
  /** Where the repository's git state really lives */
  repository: string;
  asks: TrustAsk[];
}

/** What the commit panel is told of a command that failed */
export interface CommitFailure {
  message: string;
  /** Why git failed, where it said */
  code?: GitErrorCode;
  /** The command the failure was of, where the panel can run it again */
  during?: 'push' | 'pull';
  /** A branch a checkout named that is neither here nor on a remote, which the panel offers to make */
  missingBranch?: string;
  /** What can be done about a sign-in the remote asked for */
  signIn?: SignInHelp;
  /** What the repository would have git run, when the command was not run because the repository is not trusted */
  trust?: TrustRequest;
  /** The repository git will not read because another user owns it, as git named it */
  ownership?: { directory: string };
  /** A hook of the repository's that refused the command: its name, the code it exited with and what it printed */
  hook?: { name: string; exitCode: number; output: string };
}
