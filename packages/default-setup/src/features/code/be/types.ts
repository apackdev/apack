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

// GitHub PR types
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
  /** The folder the user opened, which the repository picker lists the repositories under */
  openedDirectory: string | null;
  settings?: CodeSettings;
};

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
  githubRuntime: string | null;
}
