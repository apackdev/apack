// What source control answers its commands with, and the news it tells the Code surface. What git said stays in the git
// engine's own types (`@apackdev/git`); here is what the app adds to them, or puts together from several.
import type {
  BranchStanding,
  ConflictSides,
  DiffHunk,
  GitErrorCode,
  GitProgress,
  GitStatusFile,
  LineCount,
  MergePreview,
  RefsModel,
  RepositoryChange,
  RepositoryOperation,
  RepositorySnapshot,
  TrustAsk,
} from '@apackdev/git';
import type { SignInHelp } from './sign-in-help.ts';

export type { SignInHelp };

/** What every window hears of the repository the Code surface shows */
export type SourceControlNews = {
  /**
   * The repository of `directory` changed, on disk or by a write from any window. It says which parts changed and
   * carries none of them, so a window asks again for what it shows of those and for nothing else: an edited file is no
   * reason to read the log again
   */
  type: 'repository.CHANGED';
  directory: string;
  changed: RepositoryChange;
};

/** A checkout as the source control panel shows it */
export interface CheckoutStatus {
  files: GitStatusFile[];
  /** There are more changed files than `files` lists */
  truncated: boolean;
  /** The lines each changed file adds and removes, staged and not: absent for more files than a person reads down a list of */
  counts?: (LineCount & { staged: boolean })[];
  branch: string;
  hasUpstream: boolean;
  commitsAhead: number;
  commitsBehind: number;
  /** What a pull would do, when there is something to pull */
  pullPreview?: MergePreview;
  /** Whether git has a name and an email to write a commit with */
  hasIdentity: boolean;
  /** What git is in the middle of, when it is in the middle of anything */
  operation?: RepositoryOperation;
  slowStatus?: SlowStatus;
  /** Whether its files are watched. Where they can't be, the panel changes only when it is asked again, and says so */
  watching: boolean;
  /** Its files are watched and the watch has stopped reporting, as one on a network drive does */
  watchSilent?: true;
  /**
   * Fetching by itself has stopped, the remote having asked for a sign-in nobody was there to give: how far the branch
   * is from its upstream is as of the last fetch that worked
   */
  fetchSuspended: boolean;
  /** What can be done about that sign-in */
  signIn?: SignInHelp;
}

/**
 * A whole status took longer than its budget, and git's own file monitor or its untracked cache is off, either of
 * which would make it faster
 */
export type SlowStatus = NonNullable<RepositorySnapshot['slowStatus']> & {
  /** Whether git has a file monitor of its own on this system, which turning the speed-ups on would turn on */
  fileMonitorAvailable: boolean;
};

/** The two sides of one file's change, which an editor shows side by side */
export interface GitDiff {
  path: string;
  staged: boolean;
  originalContent: string;
  modifiedContent: string;
  isImage?: boolean;
  /** For a change that is not staged, whether its file is not UTF-8: `modifiedContent` is what can be read of it, which is not to be written over it */
  isOtherEncoding?: boolean;
  /** The pieces of the change that can be staged, or unstaged, one at a time: none for a file that is not plainly modified */
  hunks?: DiffHunk[];
  /** For a conflicted file of text, its three sides as the index holds them, each `null` where that side has no such file */
  conflict?: Pick<ConflictSides, 'base' | 'ours' | 'theirs'>;
}

/**
 * A checkout's branches, how each local one stands against what it follows by its name, and, where they could be read, its
 * tags and the names of its remotes
 */
export interface Branches {
  branches: string[];
  standing: Record<string, BranchStandingOf>;
  tags?: RefsModel['tags'];
  remotes?: string[];
}

/** How a local branch stands against the branch it follows */
export type BranchStandingOf = Pick<BranchStanding, 'upstream' | 'upstreamGone' | 'ahead' | 'behind'>;

/** What the panel does to one commit of the history: give it a new message, fold it into the one before it, or drop it */
export type RewriteAction = 'reword' | 'squash' | 'drop';

/** What the panel can begin: merging a branch in, replaying what is checked out onto one, or picking a commit onto it */
export type StartableOperation = 'merge' | 'rebase' | 'cherry-pick';

/** The commands whose progress whoever asked for one is told */
export type ProgressDuring = 'push' | 'pull' | 'checkout' | 'submodule';

/** How far along such a command is, as git says */
export type GitProgressDuring = { during: ProgressDuring } & GitProgress;

/**
 * What Undo would take back after a write that can be taken back: `null` when there is nothing, and absent when it
 * could not be read
 */
export interface UndoableAfter {
  undoable?: { id: string; summary: string } | null;
}

/** What a repository asks to be trusted for, and what names it where trust is remembered */
export interface TrustRequest {
  /** Where the repository's git state really lives */
  repository: string;
  asks: TrustAsk[];
}

/** Why a git command failed, beside its words, and what the panel can do about it */
export interface GitFailure {
  /** Why, where git said */
  code?: GitErrorCode;
  /** The command that failed, where the panel can run it again */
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
