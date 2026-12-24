// Pull requests and the sign-in to GitHub as the panel is given them: what GitHub says of a pull request, its comments
// and reviews, and the news every window hears.
import type { GitHubAccount } from './github.ts';

/** What every window is told: the account the app is signed in to GitHub as changed, or it signed out (`null`) */
export type PullRequestNews = { type: 'github.ACCOUNT_CHANGED'; account: GitHubAccount | null };

/** What a sign-in tells whoever asked for it as it goes: the code to type at `verificationUri`, good until `expiresAt` */
export interface SignInCode {
  userCode: string;
  verificationUri: string;
  expiresAt: number;
}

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
  headRefOid: string;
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
    // integration has `state` and no `status`/`conclusion`. Not our legacy — theirs, and live (`mergeability.ts`)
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

/** Where a file's diff is asked of: the comparison it is in, and the file, with the path it had before where it was renamed */
export type PRFileDiffWhere = { path: string; originalPath?: string; baseBranch: string; headBranch?: string; prNumber?: number };
