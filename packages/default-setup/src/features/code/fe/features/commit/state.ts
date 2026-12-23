import { given, type Read } from '@apackdev/state';
import type {
  BlameLine,
  ChangedFile,
  FoundRepository,
  GitStatusFile,
  HistoryCommit,
  LineCount,
  MergePreview,
  OperationMove,
  RepositoryChange,
  RepositoryOperation,
  StashEntry,
  Trailer,
  WorktreeEntry,
} from '@apackdev/git';
import { withStaged, withUnstaged } from '@apackdev/git/staging';
import { state } from '#generated/state.ts';
import type {
  Branches,
  CheckoutStatus,
  GitDiff,
  GitFailure,
  GitProgressDuring,
  ProgressDuring,
  RewriteAction,
  SignInHelp,
  SlowStatus,
  StartableOperation,
} from '#features/sourceControl/be/types.ts';
import { diffTabPath } from '../../utils/diff-tabs.ts';

/**
 * What the trailers a message ends with are read from: its last paragraph, when it has more than one. A message of
 * one paragraph has none, that being its subject (`trailersIn`), so typing one asks git nothing.
 */
export function trailerParagraph(message: string): string | undefined {
  const paragraphs = message.split(/\r?\n\s*\r?\n/).filter((paragraph) => paragraph.trim());
  return paragraphs.length > 1 ? paragraphs.at(-1) : undefined;
}

/** What an open folder row lists: the files in it that git would list, each by its path from the top of the checkout */
export interface OpenFolder {
  files: string[];
  truncated: boolean;
}

export type Refusal = { message: string } & Partial<GitFailure>;

export type OpenDiffRef = { tab: string; path: string; staged: boolean };

/** What Undo would take back */
export type Undoable = { id: string; summary: string };

/** The folder a state is over, which every one of its asks names */
interface OverFolder {
  readonly directory: string;
}
const folderOf = ({ directory }: OverFolder) => ({ directory });
const inFolder = <Input extends object>(input: Input, { directory }: OverFolder) => ({ ...input, directory });

export type RewriteRequest =
  | { type: 'commit.AMEND'; message?: string; evenIfPublished?: boolean }
  | { type: 'commit.REWRITE_COMMIT'; hash: string; action: RewriteAction; message?: string; evenIfPublished?: boolean };

export type CommitReport =
  | { type: 'OPEN_DIFF_TAB'; diff: GitDiff }
  | { type: 'ACTIVATE_DIFF_TAB'; tab: string }
  | { type: 'REFRESH_DIFF_TAB'; diff: GitDiff }
  | { type: 'OPEN_FILE_TAB'; file: GitStatusFile };

export type CommitChildReport =
  | { type: 'CHILD_ERROR'; failure: Refusal }
  | { type: 'CHILD_CLEAR_ERROR' }
  | { type: 'CHILD_UNDOABLE'; undoable: Undoable | null }
  /** `usedMessage` is the message that was committed, amended or stashed with: one typed since is for the next, and stays */
  | { type: 'CLEAR_COMMIT_MESSAGE'; usedMessage: string; clearSelection?: boolean }
  | { type: 'SET_COMMIT_MESSAGE'; message: string; expectedMessage?: string }
  | { type: 'GENERATE_MESSAGE_STARTED' }
  | { type: 'GENERATE_MESSAGE_FAILED' }
  | { type: 'REQUEST_STATUS_REFRESH' }
  | { type: 'REQUEST_LOG_REFRESH' }
  | { type: 'CHILD_PROGRESS'; progress: GitProgressDuring }
  | { type: 'CHILD_CLEAR_PROGRESS'; during: ProgressDuring }
  | { type: 'CHILD_PUBLISHED_REWRITE'; message: string; request: RewriteRequest };

const failureShown = ({
  message,
  code,
  during,
  signIn,
  trust,
  ownership,
  hook,
  missingBranch,
}: Read<Refusal>): { gitError: string; gitFailure: GitFailure; statusFailed: false } => ({
  gitError: message,
  gitFailure: { code, during, signIn, trust, ownership, hook, missingBranch },
  statusFailed: false,
});

const STATUS_READ_FAILURES: readonly GitFailure['code'][] = [
  'not-a-repository',
  'untrusted',
  'unsafe-ownership',
  'git-not-found',
  'developer-tools-missing',
  'git-too-old',
];

const statusReadClears = (statusFailed: boolean, gitFailure: Read<GitFailure> | null): boolean =>
  statusFailed || STATUS_READ_FAILURES.includes(gitFailure?.code);

const bothChanges = (one: Read<RepositoryChange> | null, other: Read<RepositoryChange>): RepositoryChange => {
  if (!one) {
    return {
      status: other.status,
      diffs: other.diffs,
      history: other.history,
      stashes: other.stashes,
      refs: other.refs,
      worktrees: other.worktrees,
      ...(other.files ? { files: [...other.files] } : {}),
    };
  }
  const named = (change: Read<RepositoryChange>) => !change.diffs || change.files !== undefined;
  const diffs = one.diffs || other.diffs;
  return {
    status: one.status || other.status,
    diffs,
    history: one.history || other.history,
    stashes: one.stashes || other.stashes,
    refs: one.refs || other.refs,
    worktrees: one.worktrees || other.worktrees,
    ...(diffs && named(one) && named(other) ? { files: [...new Set([...(one.files ?? []), ...(other.files ?? [])])] } : {}),
  };
};

const sameStashes = (one: readonly Read<StashEntry>[], other: readonly Read<StashEntry>[]) =>
  one.length === other.length
  && one.every((stash, i) => stash.ref === other[i]!.ref && stash.date === other[i]!.date && stash.message === other[i]!.message);

// ── 1. `composer` child (1 load, 4 calls) ─────────────────────────────────────────────────────────

type ComposerShape = {
  data: {
    directory: string;
    trailersMessage: string;
    trailersParagraph: string | null;
    trailersRequestMessage: string;
    trailers: Trailer[];
  };
  reports: CommitChildReport;
  calls: {
    commit: { readonly single: { message: string } };
    amend: { readonly single: { message?: string; evenIfPublished?: boolean } };
    removeTrailer: { readonly many: { message: string; trailer: Trailer } };
    generateMessage: 'many';
  };
};

export type ComposerEvent =
  | { type: 'MESSAGE_CHANGED'; message: string }
  | { type: 'COMMIT'; message: string }
  | { type: 'AMEND'; message?: string; evenIfPublished?: boolean }
  | { type: 'REMOVE_TRAILER'; message: string; trailer: Trailer }
  | { type: 'GENERATE_MESSAGE' };

export const composerState = state<ComposerShape, ComposerEvent>()({
  data: {
    directory: given,
    trailersMessage: '',
    trailersParagraph: null,
    trailersRequestMessage: '',
    trailers: [],
  },
  loads: (load) => ({
    // Read again for another last paragraph, so an answer is always of the message as it ends now
    trailers: load('sourceControl', 'readTrailers', {
      from: ['directory', 'trailersParagraph', 'trailersRequestMessage'],
      args: ({ directory, trailersParagraph, trailersRequestMessage }) =>
        trailersParagraph ? { directory, message: trailersRequestMessage } : null,
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return { data: { trailers: outcome.value } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    commit: single('sourceControl', 'commit', {
      args: inFolder,
      done: (outcome, { input, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'CLEAR_COMMIT_MESSAGE', usedMessage: input.message, clearSelection: true });
        if (outcome.value.undoable !== undefined) {
          report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
        }
        report({ type: 'REQUEST_STATUS_REFRESH' });
      },
    }),
    amend: single('sourceControl', 'amend', {
      args: inFolder,
      done: (outcome, { input, report }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind === 'published') {
            report({
              type: 'CHILD_PUBLISHED_REWRITE',
              message: outcome.failure.message,
              request: { type: 'commit.AMEND', message: input.message, evenIfPublished: input.evenIfPublished },
            });
            return;
          }
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'CLEAR_COMMIT_MESSAGE', usedMessage: input.message ?? '' });
        if (outcome.value.undoable !== undefined) {
          report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
        }
        report({ type: 'REQUEST_LOG_REFRESH' });
      },
    }),
    removeTrailer: many('sourceControl', 'removeTrailer', {
      args: inFolder,
      done: (outcome, { input, data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        if (input.message !== data.trailersMessage) return;
        const without = outcome.value;
        const paragraph = trailerParagraph(without) ?? null;
        report({ type: 'SET_COMMIT_MESSAGE', message: without, expectedMessage: input.message });
        return {
          data: {
            trailersMessage: without,
            trailersParagraph: paragraph,
            ...(paragraph !== data.trailersParagraph ? { trailersRequestMessage: without } : {}),
            ...(paragraph ? {} : { trailers: [] }),
          },
        };
      },
    }),
    generateMessage: many('sourceControl', 'generateMessage', {
      args: folderOf,
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          report({ type: 'GENERATE_MESSAGE_FAILED' });
        }
      },
    }),
  }),
  on: {
    MESSAGE_CHANGED: ({ message }, { data }) => {
      const paragraph = trailerParagraph(message) ?? null;
      if (paragraph === data.trailersParagraph && message === data.trailersMessage) return;
      return {
        data: {
          trailersMessage: message,
          trailersParagraph: paragraph,
          ...(paragraph !== data.trailersParagraph ? { trailersRequestMessage: message } : {}),
          ...(paragraph ? {} : { trailers: [] }),
        },
      };
    },
    COMMIT: ({ message }, { snapshot, call }) => {
      const trimmed = message.trim();
      if (!trimmed || snapshot.pending.commit || snapshot.pending.amend) return;
      call('commit', { message: trimmed });
    },
    AMEND: ({ message, evenIfPublished }, { snapshot, call, report }) => {
      if (snapshot.pending.commit || snapshot.pending.amend) return;
      report({ type: 'CHILD_CLEAR_ERROR' });
      call('amend', { message, evenIfPublished });
    },
    REMOVE_TRAILER: ({ message, trailer }, { call }) => {
      call('removeTrailer', { message, trailer });
    },
    GENERATE_MESSAGE: (_event, { call, report }) => {
      report({ type: 'GENERATE_MESSAGE_STARTED' });
      call('generateMessage');
    },
  },
});

// ── 2. `recovery` child (1 load, 4 calls) ─────────────────────────────────────────────────────────

type RecoveryShape = {
  data: {
    directory: string;
    revertDialogFile: GitStatusFile | null;
    discardPreviewPaths: string[] | null;
    discardPreview: { paths: string[]; notKept: string[] } | null;
    lastDiscard: { id: string; paths: string[]; notKept: string[] } | null;
    discardLeft: string[];
    lastUndoable: Undoable | null;
    undoConfirmation: string | null;
  };
  reports: CommitChildReport;
  calls: {
    discard: { readonly many: string[] };
    restoreDiscarded: { readonly many: string };
    undoLast: { readonly many: { evenIfPublished?: boolean } };
  };
};

export type RecoveryEvent =
  | { type: 'TOGGLE_REVERT_DIALOG'; file?: GitStatusFile }
  | { type: 'PREVIEW_DISCARD'; paths: string[] }
  | { type: 'REVERT_FILE'; path?: string }
  | { type: 'REVERT_FILES'; paths: string[] }
  | { type: 'UNDO_DISCARD' }
  | { type: 'DISMISS_DISCARD' }
  | { type: 'UNDO_LAST'; evenIfPublished?: boolean }
  | { type: 'DISMISS_UNDO' }
  | { type: 'SET_UNDOABLE'; undoable: Undoable | null };

export const recoveryState = state<RecoveryShape, RecoveryEvent>()({
  data: {
    directory: given,
    revertDialogFile: null,
    discardPreviewPaths: null,
    discardPreview: null,
    lastDiscard: null,
    discardLeft: [],
    lastUndoable: null,
    undoConfirmation: null,
  },
  loads: (load) => ({
    discardPreview: load('sourceControl', 'previewDiscard', {
      from: ['directory', 'discardPreviewPaths'],
      args: ({ directory, discardPreviewPaths: paths }) => (paths && paths.length > 0 ? { directory, paths } : null),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return { data: { discardPreview: { paths: data.discardPreviewPaths ?? [], notKept: outcome.value } } };
      },
    }),
  }),
  calls: ({ many }) => ({
    discard: many('sourceControl', 'discard', {
      args: (paths, { directory }) => ({ directory, paths }),
      done: (outcome, { input: paths, data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        const { id, notKept } = outcome.value;
        report({ type: 'REQUEST_STATUS_REFRESH' });
        return {
          data: {
            lastDiscard: id ? { id, paths: [...paths], notKept } : data.lastDiscard,
            discardLeft: [],
            discardPreview: null,
          },
        };
      },
    }),
    restoreDiscarded: many('sourceControl', 'restoreDiscarded', {
      args: (id, { directory }) => ({ directory, id }),
      done: (outcome, { input: id, data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_STATUS_REFRESH' });
        if (data.lastDiscard?.id !== id) return;
        return { data: { lastDiscard: null, discardLeft: outcome.value.left } };
      },
    }),
    undoLast: many('sourceControl', 'undoLast', {
      args: inFolder,
      done: (outcome, { data, report }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind === 'published') {
            return { data: { undoConfirmation: outcome.failure.message } };
          }
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return {
          data: {
            undoConfirmation: null,
            lastUndoable: 'undoable' in outcome.value ? (outcome.value.undoable ?? null) : data.lastUndoable,
          },
        };
      },
    }),
  }),
  on: {
    TOGGLE_REVERT_DIALOG: ({ file }) => ({
      data: {
        revertDialogFile: file ?? null,
        ...(file ? { discardPreviewPaths: [file.path] } : {}),
      },
    }),
    PREVIEW_DISCARD: ({ paths }) => ({ data: { discardPreviewPaths: [...paths] } }),
    REVERT_FILE: ({ path }, { data, call }) => {
      const target = data.revertDialogFile?.path ?? path;
      if (target) call('discard', [target]);
      return { data: { revertDialogFile: null } };
    },
    REVERT_FILES: ({ paths }, { call }) => {
      call('discard', paths);
    },
    UNDO_DISCARD: (_event, { data, call }) => {
      if (data.lastDiscard) call('restoreDiscarded', data.lastDiscard.id);
    },
    DISMISS_DISCARD: () => ({ data: { lastDiscard: null, discardLeft: [] } }),
    UNDO_LAST: ({ evenIfPublished }, { call }) => {
      call('undoLast', { evenIfPublished });
      return { data: { undoConfirmation: null } };
    },
    DISMISS_UNDO: () => ({ data: { lastUndoable: null, undoConfirmation: null } }),
    SET_UNDOABLE: ({ undoable }) => ({ data: { lastUndoable: undoable } }),
  },
});

// ── 3. `history` child (2 loads, 3 calls) ─────────────────────────────────────────────────────────

type HistoryShape = {
  data: {
    directory: string;
    logPath: string | null;
    logLoadCursor: string | null;
    commitLog: HistoryCommit[];
    logCursor: string | null;
    rewordHash: string | null;
    rewording: { hash: string; message: string | null } | null;
    resettingTo: string | null;
  };
  reports: CommitChildReport;
  loads: {
    log: 'single';
  };
  calls: {
    rewrite: { readonly many: { hash: string; action: RewriteAction; message?: string; evenIfPublished?: boolean } };
    revertCommit: { readonly many: string };
    reset: { readonly single: string };
  };
};

export type HistoryEvent =
  | { type: 'LOG_LIST' }
  | { type: 'LOAD_MORE_LOG' }
  | { type: 'SHOW_FILE_HISTORY'; path: string }
  | { type: 'CLEAR_FILE_HISTORY' }
  | { type: 'START_REWORD'; hash: string }
  | { type: 'CANCEL_REWORD' }
  | { type: 'REWRITE_COMMIT'; hash: string; action: RewriteAction; message?: string; evenIfPublished?: boolean }
  | { type: 'REVERT_COMMIT'; hash: string }
  | { type: 'RESET_TO_COMMIT'; hash: string };

export const historyState = state<HistoryShape, HistoryEvent>()({
  data: {
    directory: given,
    logPath: null,
    logLoadCursor: null,
    commitLog: [],
    logCursor: null,
    rewordHash: null,
    rewording: null,
    resettingTo: null,
  },
  loads: (load) => ({
    log: load('sourceControl', 'readHistory', {
      from: ['directory', 'logPath', 'logLoadCursor'],
      args: ({ directory, logPath, logLoadCursor }) => ({
        directory,
        ...(logPath ? { path: logPath } : {}),
        ...(logLoadCursor ? { cursor: logLoadCursor } : {}),
      }),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        const { commits, cursor } = outcome.value;
        return {
          data: {
            commitLog: data.logLoadCursor === null ? commits : [...data.commitLog, ...commits],
            logCursor: cursor ?? null,
          },
        };
      },
    }),
    reword: load('sourceControl', 'readCommitMessage', {
      from: ['directory', 'rewordHash'],
      args: ({ directory, rewordHash }) => (rewordHash ? { directory, hash: rewordHash } : null),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return { data: { rewording: null, rewordHash: null } };
        }
        return { data: { rewording: data.rewording && { ...data.rewording, message: outcome.value } } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    rewrite: many('sourceControl', 'rewriteCommit', {
      args: inFolder,
      done: (outcome, { input, data, report, reload }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind === 'published') {
            report({
              type: 'CHILD_PUBLISHED_REWRITE',
              message: outcome.failure.message,
              request: {
                type: 'commit.REWRITE_COMMIT',
                hash: input.hash,
                action: input.action,
                message: input.message,
                evenIfPublished: input.evenIfPublished,
              },
            });
            return;
          }
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        if (outcome.value.undoable !== undefined) {
          report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
        }
        if (data.logLoadCursor === null) reload('log');
        return { data: { rewording: null, rewordHash: null, logLoadCursor: null } };
      },
    }),
    revertCommit: many('sourceControl', 'revertCommit', {
      args: (hash, { directory }) => ({ directory, hash }),
      done: (outcome, { data, report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_STATUS_REFRESH' });
        if (data.logLoadCursor === null) reload('log');
        return { data: { logLoadCursor: null } };
      },
    }),
    reset: single('sourceControl', 'resetToCommit', {
      whenPending: 'restart',
      args: (hash, { directory }) => ({ directory, hash }),
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
        } else if (outcome.value.undoable !== undefined) {
          report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
        }
        return { data: { resettingTo: null } };
      },
    }),
  }),
  on: {
    LOG_LIST: (_event, { data, reload }) => {
      if (data.logLoadCursor === null) {
        reload('log');
        return;
      }
      return { data: { logLoadCursor: null } };
    },
    LOAD_MORE_LOG: (_event, { data }) => (data.logCursor ? { data: { logLoadCursor: data.logCursor } } : undefined),
    SHOW_FILE_HISTORY: ({ path }, { data, reload }) => {
      if (data.logPath === path && data.logLoadCursor === null) reload('log');
      return { data: { logPath: path, commitLog: [], logCursor: null, logLoadCursor: null } };
    },
    CLEAR_FILE_HISTORY: (_event, { data, reload }) => {
      if (data.logPath === null && data.logLoadCursor === null) reload('log');
      return { data: { logPath: null, commitLog: [], logCursor: null, logLoadCursor: null } };
    },
    START_REWORD: ({ hash }) => ({ data: { rewordHash: hash, rewording: { hash, message: null } } }),
    CANCEL_REWORD: () => ({ data: { rewordHash: null, rewording: null } }),
    REWRITE_COMMIT: (ev, { call, report }) => {
      report({ type: 'CHILD_CLEAR_ERROR' });
      call('rewrite', { hash: ev.hash, action: ev.action, message: ev.message, evenIfPublished: ev.evenIfPublished });
    },
    REVERT_COMMIT: ({ hash }, { call }) => {
      call('revertCommit', hash);
    },
    RESET_TO_COMMIT: ({ hash }, { call }) => {
      call('reset', hash);
      return { data: { resettingTo: hash } };
    },
  },
});

// ── 4. `remotes` child (2 loads, 11 calls) ────────────────────────────────────────────────────────

type RemotesShape = {
  data: {
    directory: string;
    availableBranches: string[];
    tags: NonNullable<Branches['tags']>;
    branchStanding: Branches['standing'];
    branchInput: string;
    mergePreviewTarget: string | null;
    mergePreview: { target: string; preview: MergePreview } | null;
    pushStopped: boolean;
    tagBusy: { name: string; action: 'push' | 'delete' } | null;
    tagPushed: { name: string } | null;
  };
  reports: CommitChildReport;
  loads: {
    branches: 'single';
  };
  calls: {
    push: 'single';
    pull: 'single';
    checkout: { readonly single: { branch: string; pull?: boolean } };
    createBranch: { readonly single: string };
    signIn: { readonly single: { host: string; during?: 'push' | 'pull' } };
    moveOperation: { readonly single: OperationMove };
    startOperation: { readonly single: { kind: StartableOperation; target: string } };
    tagPush: { readonly single: string };
    tagDelete: { readonly single: string };
    renameBranch: { readonly many: { name: string; to: string } };
    createTag: { readonly many: { name: string; commit?: string; message?: string } };
  };
};

export type RemotesEvent =
  | { type: 'GET_ALL_BRANCHES' }
  | { type: 'UPDATE_BRANCH_INPUT'; input: string }
  | { type: 'PREVIEW_MERGE'; target: string }
  | { type: 'PUSH_BRANCH' }
  | { type: 'STOP_PUSH' }
  | { type: 'PULL_BRANCH' }
  | { type: 'CHECKOUT_BRANCH'; branchName?: string; pull?: boolean }
  | { type: 'CREATE_BRANCH'; branchName: string }
  | { type: 'SET_UP_SIGN_IN'; host: string; during?: 'push' | 'pull' }
  | { type: 'MOVE_OPERATION'; move: OperationMove }
  | { type: 'START_OPERATION'; kind: StartableOperation; target: string }
  | { type: 'PUSH_TAG'; name: string }
  | { type: 'DELETE_TAG'; name: string }
  | { type: 'RENAME_BRANCH'; name: string; to: string }
  | { type: 'CREATE_TAG'; name: string; commit?: string; message?: string };

export const remotesState = state<RemotesShape, RemotesEvent>()({
  data: {
    directory: given,
    availableBranches: [],
    tags: [],
    branchStanding: {},
    branchInput: '',
    mergePreviewTarget: null,
    mergePreview: null,
    pushStopped: false,
    tagBusy: null,
    tagPushed: null,
  },
  loads: (load) => ({
    branches: load('sourceControl', 'readBranches', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return {
          data: {
            availableBranches: outcome.value.branches,
            branchStanding: outcome.value.standing,
            tags: outcome.value.tags ?? [],
          },
        };
      },
    }),
    mergePreview: load('sourceControl', 'previewMerge', {
      from: ['directory', 'mergePreviewTarget'],
      args: ({ directory, mergePreviewTarget: target }) => (target ? { directory, target } : null),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        const target = data.mergePreviewTarget;
        return { data: { mergePreview: target === null ? null : { target, preview: outcome.value } } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    push: single('sourceControl', 'push', {
      args: folderOf,
      progress: (updates, { report }) => {
        const latest = updates.at(-1);
        if (latest) report({ type: 'CHILD_PROGRESS', progress: latest });
      },
      done: (outcome, { report }) => {
        report({ type: 'CHILD_CLEAR_PROGRESS', during: 'push' });
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
        }
      },
    }),
    pull: single('sourceControl', 'pull', {
      args: folderOf,
      progress: (updates, { report }) => {
        const latest = updates.at(-1);
        if (latest) report({ type: 'CHILD_PROGRESS', progress: latest });
      },
      done: (outcome, { report }) => {
        report({ type: 'CHILD_CLEAR_PROGRESS', during: 'pull' });
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
      },
    }),
    checkout: single('sourceControl', 'checkout', {
      whenPending: 'restart',
      args: inFolder,
      progress: (updates, { report }) => {
        const latest = updates.at(-1);
        if (latest) report({ type: 'CHILD_PROGRESS', progress: latest });
      },
      done: (outcome, { report, reload }) => {
        report({ type: 'CHILD_CLEAR_PROGRESS', during: 'checkout' });
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        reload('branches');
        return { data: { branchInput: '' } };
      },
    }),
    createBranch: single('sourceControl', 'createBranch', {
      whenPending: 'restart',
      args: (branch, { directory }) => ({ directory, branch }),
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        reload('branches');
        return { data: { branchInput: '' } };
      },
    }),
    signIn: single('sourceControl', 'setUpSignIn', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { input: { during }, snapshot, call, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'CHILD_CLEAR_ERROR' });
        if (during === 'push' && !snapshot.pending.push) {
          call('push');
          return { data: { pushStopped: false } };
        }
        if (during === 'pull' && !snapshot.pending.pull) {
          call('pull');
        }
      },
    }),
    moveOperation: single('sourceControl', 'moveOperation', {
      whenPending: 'restart',
      args: (move, { directory }) => ({ directory, move }),
      done: (outcome, { report }) => {
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
      },
    }),
    startOperation: single('sourceControl', 'startOperation', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        if (outcome.value.undoable !== undefined) {
          report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
        }
        report({ type: 'REQUEST_LOG_REFRESH' });
      },
    }),
    tagPush: single('sourceControl', 'pushTag', {
      whenPending: 'restart',
      args: (name, { directory }) => ({ directory, name }),
      done: (outcome, { input: name, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return { data: { tagBusy: null } };
        }
        return { data: { tagBusy: null, tagPushed: { name } } };
      },
    }),
    tagDelete: single('sourceControl', 'deleteTag', {
      whenPending: 'restart',
      args: (name, { directory }) => ({ directory, name }),
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return { data: { tagBusy: null } };
        }
        report({ type: 'REQUEST_LOG_REFRESH' });
        reload('branches');
        return { data: { tagBusy: null } };
      },
    }),
    renameBranch: many('sourceControl', 'renameBranch', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_LOG_REFRESH' });
        reload('branches');
      },
    }),
    createTag: many('sourceControl', 'createTag', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_LOG_REFRESH' });
        reload('branches');
      },
    }),
  }),
  on: {
    GET_ALL_BRANCHES: (_event, { reload }) => {
      reload('branches');
    },
    UPDATE_BRANCH_INPUT: ({ input }) => ({ data: { branchInput: input } }),
    PREVIEW_MERGE: ({ target }) => ({ data: { mergePreviewTarget: target } }),
    PUSH_BRANCH: (_event, { snapshot, call }) => {
      if (snapshot.pending.push) return;
      call('push');
      return { data: { pushStopped: false } };
    },
    STOP_PUSH: (_event, { snapshot, cancel, report }) => {
      if (!snapshot.pending.push) return;
      cancel('push');
      report({ type: 'CHILD_CLEAR_PROGRESS', during: 'push' });
      return { data: { pushStopped: true } };
    },
    PULL_BRANCH: (_event, { snapshot, call }) => {
      if (snapshot.pending.pull) return;
      call('pull');
    },
    CHECKOUT_BRANCH: ({ branchName, pull }, { data, cancel, call, report }) => {
      const target = (branchName ?? data.branchInput).trim();
      if (!target) return;
      cancel('createBranch');
      report({ type: 'CHILD_CLEAR_PROGRESS', during: 'checkout' });
      call('checkout', { branch: target, ...(pull !== undefined ? { pull } : {}) });
    },
    CREATE_BRANCH: ({ branchName }, { cancel, call, report }) => {
      const target = branchName.trim();
      if (!target) return;
      cancel('checkout');
      report({ type: 'CHILD_CLEAR_ERROR' });
      report({ type: 'CHILD_CLEAR_PROGRESS', during: 'checkout' });
      call('createBranch', target);
    },
    SET_UP_SIGN_IN: ({ host, during }, { call }) => {
      call('signIn', { host, during });
    },
    MOVE_OPERATION: ({ move }, { call, report }) => {
      report({ type: 'CHILD_CLEAR_ERROR' });
      call('moveOperation', move);
    },
    START_OPERATION: ({ kind, target }, { call, report }) => {
      report({ type: 'CHILD_CLEAR_ERROR' });
      call('startOperation', { kind, target });
    },
    PUSH_TAG: ({ name }, { cancel, call }) => {
      cancel('tagDelete');
      call('tagPush', name);
      return { data: { tagBusy: { name, action: 'push' } } };
    },
    DELETE_TAG: ({ name }, { cancel, call }) => {
      cancel('tagPush');
      call('tagDelete', name);
      return { data: { tagBusy: { name, action: 'delete' } } };
    },
    RENAME_BRANCH: ({ name, to }, { call }) => {
      call('renameBranch', { name, to });
    },
    CREATE_TAG: ({ name, commit, message }, { call }) => {
      call('createTag', { name, commit, message });
    },
  },
});

// ── 5. `stashes` child (1 load, 6 calls) ──────────────────────────────────────────────────────────

type StashesShape = {
  data: {
    directory: string;
    stashList: StashEntry[];
    stashFiles: Record<string, ChangedFile[]>;
    stashTakesMessage: boolean;
  };
  reports: CommitChildReport;
  loads: {
    stashes: 'single';
  };
  calls: {
    stashFiles: 'each';
    stash: { readonly single: { message?: string; stagedOnly?: boolean; paths?: string[] } };
    stashApply: { readonly many: number };
    stashPop: { readonly many: number };
    stashDrop: { readonly many: number };
    stashClear: 'many';
  };
};

export type StashesEvent =
  | { type: 'STASH_LIST' }
  | { type: 'TOGGLE_STASH_FILES'; index: number }
  | { type: 'STASH_PUSH'; message?: string; stagedOnly?: boolean; paths?: string[]; takesMessage?: boolean }
  | { type: 'STASH_APPLY'; index: number }
  | { type: 'STASH_POP'; index: number }
  | { type: 'STASH_DROP'; index: number }
  | { type: 'STASH_CLEAR' };

export const stashesState = state<StashesShape, StashesEvent>()({
  data: {
    directory: given,
    stashList: [],
    stashFiles: {},
    stashTakesMessage: false,
  },
  loads: (load) => ({
    stashes: load('sourceControl', 'readStashes', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { data, cancel, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        const stashes = outcome.value;
        if (sameStashes(data.stashList, stashes)) return { data: { stashList: stashes } };
        cancel('stashFiles');
        return { data: { stashList: stashes, stashFiles: {} } };
      },
    }),
  }),
  calls: ({ single, each, many }) => ({
    stashFiles: each('sourceControl', 'readStashChanges', {
      whenPending: 'restart',
      args: (key, { directory }) => ({ directory, index: Number(key) }),
      done: (outcome, { key, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return {
          data: (d) => {
            d.stashFiles[key] = outcome.value;
          },
        };
      },
    }),
    stash: single('sourceControl', 'stash', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { data, input, report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return { data: { stashTakesMessage: false } };
        }
        if (data.stashTakesMessage) report({ type: 'CLEAR_COMMIT_MESSAGE', usedMessage: input.message ?? '' });
        report({ type: 'REQUEST_STATUS_REFRESH' });
        return { data: { stashTakesMessage: false } };
      },
    }),
    stashApply: many('sourceControl', 'applyStash', {
      args: (index, { directory }) => ({ directory, index }),
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_STATUS_REFRESH' });
        reload('stashes');
      },
    }),
    stashPop: many('sourceControl', 'popStash', {
      args: (index, { directory }) => ({ directory, index }),
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        report({ type: 'REQUEST_STATUS_REFRESH' });
        reload('stashes');
      },
    }),
    stashDrop: many('sourceControl', 'dropStash', {
      args: (index, { directory }) => ({ directory, index }),
      done: (outcome, { report }) => {
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
        else if (outcome.value.undoable !== undefined) report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
      },
    }),
    stashClear: many('sourceControl', 'clearStashes', {
      args: folderOf,
      done: (outcome, { report }) => {
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
        else if (outcome.value.undoable !== undefined) report({ type: 'CHILD_UNDOABLE', undoable: outcome.value.undoable });
      },
    }),
  }),
  on: {
    STASH_LIST: (_event, { reload }) => {
      reload('stashes');
    },
    TOGGLE_STASH_FILES: ({ index }, { data, cancel, call }) => {
      const key = String(index);
      if (key in data.stashFiles) {
        cancel('stashFiles', key);
        return {
          data: (d) => {
            delete d.stashFiles[key];
          },
        };
      }
      call('stashFiles', key);
    },
    STASH_PUSH: ({ message, stagedOnly, paths, takesMessage }, { call }) => {
      call('stash', { message, stagedOnly, paths });
      return { data: { stashTakesMessage: takesMessage === true } };
    },
    STASH_APPLY: ({ index }, { call }) => {
      call('stashApply', index);
    },
    STASH_POP: ({ index }, { call }) => {
      call('stashPop', index);
    },
    STASH_DROP: ({ index }, { call }) => {
      call('stashDrop', index);
    },
    STASH_CLEAR: (_event, { call }) => {
      call('stashClear');
    },
  },
});

// ── 6. `worktrees` child (1 load, 4 mutually exclusive substates) ─────────────────────────────────

type WorktreesShape = {
  data: {
    directory: string;
    worktreeList: WorktreeEntry[];
  };
  reports: CommitChildReport;
  loads: {
    worktrees: 'single';
  };
  states: {
    idle: {};
    adding: { data: { request: { path: string; branch?: string; createBranch?: boolean } } };
    removing: { data: { request: { path: string; force?: boolean } } };
    switching: { data: { path: string } };
  };
};

export type WorktreesEvent =
  | { type: 'WORKTREE_LIST' }
  | { type: 'WORKTREE_ADD'; path: string; branch?: string; createBranch?: boolean }
  | { type: 'WORKTREE_REMOVE'; path: string; force?: boolean }
  | { type: 'WORKTREE_SWITCH'; path: string };

export const worktreesState = state<WorktreesShape, WorktreesEvent>()({
  data: {
    directory: given,
    worktreeList: [],
  },
  initial: 'idle',
  loads: (load) => ({
    worktrees: load('sourceControl', 'readWorktrees', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { report }) => {
        if (!outcome.ok) {
          report({ type: 'CHILD_ERROR', failure: outcome.failure });
          return;
        }
        return { data: { worktreeList: outcome.value } };
      },
    }),
  }),
  on: {
    WORKTREE_LIST: (_event, { reload }) => {
      reload('worktrees');
    },
    WORKTREE_ADD: (ev) => ({
      at: 'adding',
      data: { request: { path: ev.path, branch: ev.branch, createBranch: ev.createBranch } },
    }),
    WORKTREE_REMOVE: (ev) => ({
      at: 'removing',
      data: { request: { path: ev.path, force: ev.force } },
    }),
    WORKTREE_SWITCH: ({ path }) => ({
      at: 'switching',
      data: { path },
    }),
  },
  states: {
    idle: {},
    adding: {
      data: { request: given },
      run: async ({ data, ask, report, reload }) => {
        const outcome = await ask('sourceControl', 'addWorktree', inFolder(data.request, data));
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
        else reload('worktrees');
        return { at: 'idle' };
      },
      failed: (error, { report }) => {
        report({ type: 'CHILD_ERROR', failure: { message: error instanceof Error ? error.message : String(error) } });
        return { at: 'idle' };
      },
    },
    removing: {
      data: { request: given },
      run: async ({ data, ask, report, reload }) => {
        const outcome = await ask('sourceControl', 'removeWorktree', inFolder(data.request, data));
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
        else reload('worktrees');
        return { at: 'idle' };
      },
      failed: (error, { report }) => {
        report({ type: 'CHILD_ERROR', failure: { message: error instanceof Error ? error.message : String(error) } });
        return { at: 'idle' };
      },
    },
    switching: {
      data: { path: given },
      run: async ({ data, ask, report }) => {
        const outcome = await ask('sourceControl', 'switchWorktree', { directory: data.directory, path: data.path });
        if (!outcome.ok) report({ type: 'CHILD_ERROR', failure: outcome.failure });
        return { at: 'idle' };
      },
      failed: (error, { report }) => {
        report({ type: 'CHILD_ERROR', failure: { message: error instanceof Error ? error.message : String(error) } });
        return { at: 'idle' };
      },
    },
  },
});

// ── 7. `commit` root + `commit.open` (3 loads, 13 calls, 6 starts) ────────────────────────────────

export type CommitShape = {
  data: {
    isShown: boolean;
    commitMessage: string;
    appliedHunks: Record<string, string[]>;
    openDiffs: OpenDiffRef[];
    isGeneratingMessage: boolean;
  };
  reports: CommitReport;
  states: {
    closed: {};
    open: {
      data: {
        directory: string;
        /** The folder the user opened, whose repositories the picker lists: `directory`, or one it is somewhere under */
        openedDirectory: string;
        statusLoadingShown: boolean;
        blamePath: string | null;
        gitStatus: GitStatusFile[];
        gitBranch: string;
        hasIdentity: boolean;
        pullPreview: MergePreview | null;
        slowStatus: SlowStatus | null;
        gitError: string | null;
        gitFailure: GitFailure | null;
        statusFailed: boolean;
        selectedGitFile: GitStatusFile | null;
        lineCounts: Record<string, LineCount>;
        blame: { path: string; lines: BlameLine[] } | null;
        repositories: FoundRepository[];
        hasUpstream: boolean;
        commitsAhead: number;
        commitsBehind: number;
        isStatusTruncated: boolean;
        isWatchingRepository: boolean;
        isWatchSilent: boolean;
        operation: RepositoryOperation | null;
        isFetchSuspended: boolean;
        fetchSignIn: SignInHelp | null;
        openFolders: Record<string, OpenFolder>;
        updatingSubmodule: string | null;
        progress: GitProgressDuring | null;
        rewriteConfirmation: { message: string; request: RewriteRequest } | null;
      };
      loads: {
        status: 'single';
        repositories: 'single';
      };
      calls: {
        diff: { readonly each: { path: string; staged: boolean } };
        diffRefresh: { readonly each: { path: string; staged: boolean } };
        stage: { readonly many: string[] };
        unstage: { readonly many: string[] };
        trustRepository: { readonly many: string };
        trustOwnership: 'many';
        resolveConflict: { readonly many: { path: string; strategy: 'ours' | 'theirs' } };
        markResolved: { readonly many: string };
        resolveAllConflicts: { readonly many: 'ours' | 'theirs' };
        untracked: 'each';
        hunk: { readonly single: { path: string; staged: boolean; hunk: string } };
        speedUp: 'single';
        submodule: { readonly single: string };
      };
      starts: {
        composer: typeof composerState;
        recovery: typeof recoveryState;
        history: typeof historyState;
        remotes: typeof remotesState;
        stashes: typeof stashesState;
        worktrees: typeof worktreesState;
      };
      states: {
        hidden: {
          data: {
            missedChange: RepositoryChange | null;
          };
        };
        shown: {};
      };
    };
  };
};

export type CommitEvent =
  | { type: 'CODE_STARTED'; directory: string; openedDirectory: string }
  | { type: 'OPEN_DIFFS_CHANGED'; openDiffs: OpenDiffRef[] }
  | { type: 'commit.SHOWN' }
  | { type: 'commit.HIDDEN' }
  | { type: 'commit.SELECT_FILE'; file: GitStatusFile }
  | { type: 'commit.CLEAR_DIFF' }
  | { type: 'commit.OPEN_FILE'; file: GitStatusFile }
  | { type: 'commit.SELECT_REPOSITORY'; path: string }
  | { type: 'commit.UPDATE_MESSAGE'; message: string }
  | { type: 'commit.VIEW_DIFF'; path: string; staged: boolean }
  | { type: 'commit.REFRESH_STATUS' }
  | { type: 'commit.READ_STATUS' }
  | { type: 'repository.CHANGED'; changed: RepositoryChange }
  | { type: 'commit.STAGE_FILES'; paths: string[] }
  | { type: 'commit.UNSTAGE_FILES'; paths: string[] }
  | { type: 'commit.SHOW_BLAME'; path: string }
  | { type: 'commit.CLEAR_BLAME' }
  | { type: 'commit.TOGGLE_FOLDER'; path: string }
  | { type: 'commit.APPLY_HUNK'; path: string; staged: boolean; hunk: string }
  | { type: 'commit.SPEED_UP_STATUS' }
  | { type: 'commit.UPDATE_SUBMODULE'; path: string }
  | { type: 'commit.TRUST_REPOSITORY'; repository?: string }
  | { type: 'commit.TRUST_OWNERSHIP' }
  | { type: 'commit.RESOLVE_CONFLICT'; path: string; strategy: 'ours' | 'theirs' }
  | { type: 'commit.MARK_RESOLVED'; path: string }
  | { type: 'commit.RESOLVE_ALL_CONFLICTS'; strategy: 'ours' | 'theirs' }
  | { type: 'commit.DISMISS_ERROR' }
  | { type: 'commit.CONFIRM_REWRITE' }
  | { type: 'commit.DISMISS_REWRITE' }
  | { type: 'commit.MESSAGE_GENERATION'; status: 'generating' }
  | { type: 'commit.MESSAGE_GENERATION'; status: 'generated' | 'failed'; data: { message: string } }
  // Reports from the 6 children
  | (CommitChildReport & { from?: string });

const openInitialData = (directory: string, openedDirectory: string) => ({
  directory,
  openedDirectory,
  statusLoadingShown: true,
  blamePath: null as string | null,
  gitStatus: [] as GitStatusFile[],
  gitBranch: '',
  hasIdentity: true,
  pullPreview: null as MergePreview | null,
  slowStatus: null as SlowStatus | null,
  gitError: null as string | null,
  gitFailure: null as GitFailure | null,
  statusFailed: false,
  selectedGitFile: null as GitStatusFile | null,
  lineCounts: {} as Record<string, LineCount>,
  blame: null as { path: string; lines: BlameLine[] } | null,
  repositories: [] as FoundRepository[],
  hasUpstream: true,
  commitsAhead: 0,
  commitsBehind: 0,
  isStatusTruncated: false,
  isWatchingRepository: true,
  isWatchSilent: false,
  operation: null as RepositoryOperation | null,
  isFetchSuspended: false,
  fetchSignIn: null as SignInHelp | null,
  openFolders: {} as Record<string, OpenFolder>,
  updatingSubmodule: null as string | null,
  progress: null as GitProgressDuring | null,
  rewriteConfirmation: null as { message: string; request: RewriteRequest } | null,
});

const applyStatus = (
  status: Read<CheckoutStatus>,
  stagingUnderWay: boolean,
  currentFiles: readonly Read<GitStatusFile>[],
  currentError: string | null,
  currentFailure: Read<GitFailure> | null,
  statusFailed: boolean,
) => {
  const clears = statusReadClears(statusFailed, currentFailure);
  return {
    lineCounts: Object.fromEntries((status.counts ?? []).map((c) => [`${c.staged}:${c.path}`, c])),
    gitStatus: stagingUnderWay ? [...(currentFiles as GitStatusFile[])] : [...(status.files as GitStatusFile[])],
    hasIdentity: status.hasIdentity,
    pullPreview: status.pullPreview ?? null,
    slowStatus: status.slowStatus ?? null,
    gitBranch: status.branch,
    hasUpstream: status.hasUpstream,
    commitsAhead: status.commitsAhead,
    commitsBehind: status.commitsBehind,
    isStatusTruncated: status.truncated,
    isWatchingRepository: status.watching,
    operation: status.operation ?? null,
    isFetchSuspended: status.fetchSuspended,
    isWatchSilent: status.watchSilent === true,
    fetchSignIn: status.signIn ?? null,
    gitError: clears ? null : currentError,
    gitFailure: clears ? null : currentFailure,
    statusFailed: false,
    statusLoadingShown: false,
  };
};

const withoutAppliedHunks = (appliedHunks: Readonly<Record<string, readonly string[]>>, tab: string) => {
  if (!(tab in appliedHunks)) return undefined;
  const { [tab]: _removed, ...rest } = appliedHunks;
  return rest;
};

export const commitState = state<CommitShape, CommitEvent>()({
  data: {
    isShown: false,
    commitMessage: '',
    appliedHunks: {},
    openDiffs: [],
    isGeneratingMessage: false,
  },
  initial: 'closed',
  on: {
    CODE_STARTED: ({ directory, openedDirectory }) =>
      directory
        ? {
            at: 'open',
            data: { ...openInitialData(directory, openedDirectory), appliedHunks: {}, commitMessage: '', isGeneratingMessage: false },
          }
        : { at: 'closed', data: { appliedHunks: {}, commitMessage: '', isGeneratingMessage: false } },
    OPEN_DIFFS_CHANGED: ({ openDiffs }) => ({ data: { openDiffs: [...openDiffs] } }),
    'commit.SHOWN': () => ({ data: { isShown: true } }),
    'commit.HIDDEN': () => ({ data: { isShown: false } }),
    'commit.UPDATE_MESSAGE': ({ message }) => ({ data: { commitMessage: message } }),
    'commit.OPEN_FILE': ({ file }, { report }) => {
      report({ type: 'OPEN_FILE_TAB', file });
    },
    'commit.SELECT_REPOSITORY': ({ path }, { tell }) => {
      tell('code', { type: 'SELECT_REPOSITORY', path });
    },
    'commit.MESSAGE_GENERATION': (event) => {
      if (event.status === 'generating') return { data: { isGeneratingMessage: true } };
      if (event.status === 'generated') return { data: { isGeneratingMessage: false, commitMessage: event.data.message } };
      return { data: { isGeneratingMessage: false } };
    },
  },
  states: {
    closed: {},
    open: {
      initial: (data) => (data.isShown ? 'shown' : 'hidden'),
      data: {
        directory: given,
        openedDirectory: given,
        statusLoadingShown: true,
        blamePath: null,
        gitStatus: [],
        gitBranch: '',
        hasIdentity: true,
        pullPreview: null,
        slowStatus: null,
        gitError: null,
        gitFailure: null,
        statusFailed: false,
        selectedGitFile: null,
        lineCounts: {},
        blame: null,
        repositories: [],
        hasUpstream: true,
        commitsAhead: 0,
        commitsBehind: 0,
        isStatusTruncated: false,
        isWatchingRepository: true,
        isWatchSilent: false,
        operation: null,
        isFetchSuspended: false,
        fetchSignIn: null,
        openFolders: {},
        updatingSubmodule: null,
        progress: null,
        rewriteConfirmation: null,
      },
      starts: (start) => ({
        composer: start(composerState, { given: folderOf }),
        recovery: start(recoveryState, { given: folderOf }),
        history: start(historyState, { given: folderOf }),
        remotes: start(remotesState, { given: folderOf }),
        stashes: start(stashesState, { given: folderOf }),
        worktrees: start(worktreesState, { given: folderOf }),
      }),
      loads: (load) => ({
        status: load('sourceControl', 'readStatus', {
          from: ['directory'],
          args: folderOf,
          done: (outcome, { data, snapshot, call }) => {
            if (!outcome.ok) {
              return {
                data: {
                  ...failureShown(outcome.failure),
                  statusFailed: true,
                  statusLoadingShown: false,
                },
              };
            }
            const stagingUnderWay = snapshot.pending.stage + snapshot.pending.unstage > 0;
            const statusData = applyStatus(
              outcome.value,
              stagingUnderWay,
              data.gitStatus,
              data.gitError,
              data.gitFailure,
              data.statusFailed,
            );

            // Follow open untracked folders: close those gone from status, re-list the rest
            const rows = new Set(statusData.gitStatus.filter((file) => file.isDirectory).map((file) => file.path));
            const openKeys = Object.keys(data.openFolders);
            const hasStale = openKeys.some((path) => !rows.has(path));
            const nextOpenFolders = hasStale
              ? Object.fromEntries(Object.entries(data.openFolders).filter(([path]) => rows.has(path)))
              : undefined;
            for (const path of openKeys) {
              if (rows.has(path)) {
                call('untracked', path);
              }
            }

            return {
              data: {
                ...statusData,
                ...(nextOpenFolders ? { openFolders: nextOpenFolders } : {}),
              },
            };
          },
        }),
        repositories: load('sourceControl', 'findRepositories', {
          from: ['openedDirectory'],
          args: ({ openedDirectory }) => ({ under: openedDirectory }),
          done: (outcome) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            return { data: { repositories: outcome.value.repositories } };
          },
        }),
        blame: load('sourceControl', 'readBlame', {
          from: ['directory', 'blamePath'],
          args: ({ directory, blamePath: path }) => (path ? { directory, path } : null),
          done: (outcome, { data: { blamePath: path } }) => {
            if (!outcome.ok) return { data: { blame: null, ...failureShown(outcome.failure) } };
            return { data: { blame: path === null ? null : { path, lines: outcome.value } } };
          },
        }),
      }),
      calls: ({ single, each, many }) => ({
        stage: many('sourceControl', 'stage', {
          args: (paths, { directory }) => ({ directory, paths }),
          done: (outcome, { snapshot, reload }) => {
            if (snapshot.pending.stage + snapshot.pending.unstage === 0) reload('status');
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
          },
        }),
        unstage: many('sourceControl', 'unstage', {
          args: (paths, { directory }) => ({ directory, paths }),
          done: (outcome, { snapshot, reload }) => {
            if (snapshot.pending.stage + snapshot.pending.unstage === 0) reload('status');
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
          },
        }),
        trustRepository: many('sourceControl', 'trustRepository', {
          args: (repository, { directory }) => ({ directory, repository }),
          done: (outcome, { reload }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            reload('status');
            return { data: { gitError: null, gitFailure: null } };
          },
        }),
        trustOwnership: many('sourceControl', 'trustOwnership', {
          args: folderOf,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            reload('status');
            return { data: { gitError: null, gitFailure: null } };
          },
        }),
        resolveConflict: many('sourceControl', 'resolveConflict', {
          args: inFolder,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            reload('status');
          },
        }),
        // Staging a conflicted file is how git is told that it is resolved
        markResolved: many('sourceControl', 'stage', {
          args: (path, { directory }) => ({ directory, paths: [path] }),
          done: (outcome, { reload }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            reload('status');
          },
        }),
        resolveAllConflicts: many('sourceControl', 'resolveAllConflicts', {
          args: (strategy, { directory }) => ({ directory, strategy }),
          done: (outcome, { reload }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            reload('status');
          },
        }),
        untracked: each('sourceControl', 'readUntracked', {
          whenPending: 'restart',
          args: (path, { directory }) => ({ directory, path }),
          done: (outcome, { key, data }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            if (!(key in data.openFolders)) return;
            return {
              data: (d) => {
                d.openFolders[key] = { files: outcome.value.files, truncated: outcome.value.truncated };
              },
            };
          },
        }),
        hunk: single('sourceControl', 'applyHunk', {
          whenPending: 'restart',
          args: inFolder,
          done: (outcome, { input }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            const tab = diffTabPath(input);
            return {
              data: (d) => {
                const existing = d.appliedHunks[tab] ?? [];
                d.appliedHunks[tab] = [...existing, input.hunk];
              },
            };
          },
        }),
        speedUp: single('sourceControl', 'speedUpStatus', {
          whenPending: 'restart',
          args: folderOf,
          done: (outcome) => (outcome.ok ? { data: { slowStatus: null } } : { data: failureShown(outcome.failure) }),
        }),
        submodule: single('sourceControl', 'updateSubmodule', {
          args: (path, { directory }) => ({ directory, path }),
          progress: (updates) => {
            const latest = updates.at(-1);
            return latest ? { data: { progress: latest } } : undefined;
          },
          done: (outcome, { data }) => {
            const clearProgress = data.progress?.during === 'submodule' ? { progress: null } : {};
            return {
              data: {
                ...clearProgress,
                updatingSubmodule: null,
                ...(outcome.ok ? {} : failureShown(outcome.failure)),
              },
            };
          },
        }),
        diff: each('sourceControl', 'readDiff', {
          whenPending: 'restart',
          args: (_tab, input, { directory }) => ({ ...input, directory }),
          done: (outcome, { data, report }) => {
            if (!outcome.ok) return { data: failureShown(outcome.failure) };
            const diff = outcome.value;
            report({ type: 'OPEN_DIFF_TAB', diff });
            const nextApplied = withoutAppliedHunks(data.appliedHunks, diffTabPath(diff));
            return nextApplied ? { data: { appliedHunks: nextApplied } } : undefined;
          },
        }),
        diffRefresh: each('sourceControl', 'readDiff', {
          whenPending: 'restart',
          args: (_tab, input, { directory }) => ({ ...input, directory }),
          done: (outcome, { data, report }) => {
            if (!outcome.ok) return;
            const diff = outcome.value;
            report({ type: 'REFRESH_DIFF_TAB', diff });
            const nextApplied = withoutAppliedHunks(data.appliedHunks, diffTabPath(diff));
            return nextApplied ? { data: { appliedHunks: nextApplied } } : undefined;
          },
        }),
      }),
      on: {
        'commit.VIEW_DIFF': ({ path, staged }, { data, call, report }) => {
          const tab = diffTabPath({ path, staged });
          if (data.openDiffs.some((d) => d.tab === tab)) {
            report({ type: 'ACTIVATE_DIFF_TAB', tab });
            call('diffRefresh', tab, { path, staged });
            return;
          }
          call('diff', tab, { path, staged });
        },
        CODE_STARTED: ({ directory, openedDirectory }, { data, tell, child, reload }) => {
          if (!directory) {
            return { at: 'closed', data: { appliedHunks: {}, commitMessage: '', isGeneratingMessage: false } };
          }
          if (directory !== data.directory) {
            return {
              at: 'open',
              data: { ...openInitialData(directory, openedDirectory), appliedHunks: {}, commitMessage: '', isGeneratingMessage: false },
            };
          }
          // Same folder (e.g., reconnect): keep current state and refresh lists
          tell(child('stashes'), { type: 'STASH_LIST' });
          tell(child('worktrees'), { type: 'WORKTREE_LIST' });
          tell(child('remotes'), { type: 'GET_ALL_BRANCHES' });
          tell(child('history'), { type: 'LOG_LIST' });
          reload('status');
          if (openedDirectory === data.openedDirectory) reload('repositories');
          return { data: { statusLoadingShown: true, openedDirectory } };
        },
        'commit.SELECT_FILE': ({ file }) => ({ data: { selectedGitFile: file } }),
        'commit.CLEAR_DIFF': () => ({ data: { selectedGitFile: null } }),
        'commit.UPDATE_MESSAGE': ({ message }, { tell, child }) => {
          tell(child('composer'), { type: 'MESSAGE_CHANGED', message });
          return { data: { commitMessage: message } };
        },
        'commit.MESSAGE_GENERATION': (event, { tell, child }) => {
          if (event.status === 'generating') return { data: { isGeneratingMessage: true } };
          if (event.status === 'generated') {
            tell(child('composer'), { type: 'MESSAGE_CHANGED', message: event.data.message });
            return { data: { isGeneratingMessage: false, commitMessage: event.data.message } };
          }
          return { data: { gitError: event.data.message, gitFailure: {}, isGeneratingMessage: false } };
        },
        'commit.REFRESH_STATUS': (_event, { reload }) => {
          reload('status');
          return { data: { statusLoadingShown: true } };
        },
        'commit.READ_STATUS': (_event, { reload }) => {
          reload('status');
        },
        'commit.STAGE_FILES': ({ paths }, { data, call }) => {
          call('stage', paths);
          return { data: { gitStatus: withStaged([...data.gitStatus], paths) } };
        },
        'commit.UNSTAGE_FILES': ({ paths }, { data, call }) => {
          call('unstage', paths);
          return { data: { gitStatus: withUnstaged([...data.gitStatus], paths) } };
        },
        'commit.SHOW_BLAME': ({ path }) => ({
          data: { blamePath: path, blame: { path, lines: [] } },
        }),
        'commit.CLEAR_BLAME': () => ({ data: { blamePath: null, blame: null } }),
        'commit.TOGGLE_FOLDER': ({ path }, { data, cancel, call }) => {
          if (path in data.openFolders) {
            cancel('untracked', path);
            return {
              data: (d) => {
                delete d.openFolders[path];
              },
            };
          }
          call('untracked', path);
          return {
            data: (d) => {
              d.openFolders[path] = { files: [], truncated: false };
            },
          };
        },
        'commit.APPLY_HUNK': (ev, { call }) => {
          call('hunk', { path: ev.path, staged: ev.staged, hunk: ev.hunk });
          return { data: { gitError: null, gitFailure: null } };
        },
        'commit.SPEED_UP_STATUS': (_event, { call }) => {
          call('speedUp');
        },
        'commit.UPDATE_SUBMODULE': ({ path }, { snapshot, call }) => {
          if (snapshot.pending.submodule) return;
          call('submodule', path);
          return { data: { updatingSubmodule: path, gitError: null, gitFailure: null } };
        },
        'commit.TRUST_REPOSITORY': ({ repository }, { data, call }) => {
          const target = repository ?? data.gitFailure?.trust?.repository;
          if (target) call('trustRepository', target);
        },
        'commit.TRUST_OWNERSHIP': (_event, { data, call }) => {
          if (data.gitFailure?.ownership) call('trustOwnership');
        },
        'commit.RESOLVE_CONFLICT': ({ path, strategy }, { call }) => {
          call('resolveConflict', { path, strategy });
        },
        'commit.MARK_RESOLVED': ({ path }, { call }) => {
          call('markResolved', path);
        },
        'commit.RESOLVE_ALL_CONFLICTS': ({ strategy }, { call }) => {
          call('resolveAllConflicts', strategy);
        },
        'commit.DISMISS_ERROR': () => ({ data: { gitError: null, gitFailure: null, statusFailed: false } }),
        'commit.CONFIRM_REWRITE': (_event, { data, tell, child }) => {
          const req = data.rewriteConfirmation?.request;
          if (!req) return { data: { rewriteConfirmation: null } };
          if (req.type === 'commit.AMEND') {
            tell(child('composer'), { type: 'AMEND', message: req.message, evenIfPublished: true });
          } else {
            tell(child('history'), {
              type: 'REWRITE_COMMIT',
              hash: req.hash,
              action: req.action,
              message: req.message,
              evenIfPublished: true,
            });
          }
          return { data: { rewriteConfirmation: null } };
        },
        'commit.DISMISS_REWRITE': () => ({ data: { rewriteConfirmation: null } }),

        // ── Reports from the 6 children ─────────────────────────────────────────
        CHILD_ERROR: ({ failure }) => ({ data: failureShown(failure) }),
        CHILD_CLEAR_ERROR: () => ({ data: { gitError: null, gitFailure: null, rewriteConfirmation: null } }),
        CHILD_UNDOABLE: ({ undoable }, { tell, child }) => {
          tell(child('recovery'), { type: 'SET_UNDOABLE', undoable });
        },
        CLEAR_COMMIT_MESSAGE: ({ usedMessage, clearSelection }, { data, tell, child }) => {
          // Compared as git is given it, without the space around it
          const isStillThere = data.commitMessage.trim() === usedMessage.trim();
          if (isStillThere) tell(child('composer'), { type: 'MESSAGE_CHANGED', message: '' });
          return {
            data: {
              ...(isStillThere ? { commitMessage: '' } : {}),
              ...(clearSelection ? { selectedGitFile: null } : {}),
            },
          };
        },
        SET_COMMIT_MESSAGE: ({ message, expectedMessage }, { data }) => {
          if (expectedMessage !== undefined && data.commitMessage !== expectedMessage) return;
          return { data: { commitMessage: message } };
        },
        GENERATE_MESSAGE_STARTED: () => ({ data: { isGeneratingMessage: true } }),
        GENERATE_MESSAGE_FAILED: () => ({ data: { isGeneratingMessage: false } }),
        REQUEST_STATUS_REFRESH: (_event, { reload }) => {
          reload('status');
        },
        REQUEST_LOG_REFRESH: (_event, { tell, child }) => {
          tell(child('history'), { type: 'LOG_LIST' });
        },
        CHILD_PROGRESS: ({ progress }) => ({ data: { progress } }),
        CHILD_CLEAR_PROGRESS: ({ during }, { data }) => (data.progress?.during === during ? { data: { progress: null } } : undefined),
        CHILD_PUBLISHED_REWRITE: ({ message, request }) => ({
          data: { rewriteConfirmation: { message, request } },
        }),
      },
      states: {
        hidden: {
          data: {
            missedChange: null,
          },
          on: {
            'commit.HIDDEN': () => {},
            'repository.CHANGED': ({ changed }, { data }) => ({
              data: { missedChange: bothChanges(data.missedChange, changed) },
            }),
            'commit.SHOWN': (_event, { data, tell, child, call, reload }) => {
              const missed = data.missedChange;
              if (missed) {
                if (missed.history || missed.refs) tell(child('history'), { type: 'LOG_LIST' });
                if (missed.stashes) tell(child('stashes'), { type: 'STASH_LIST' });
                if (missed.worktrees) tell(child('worktrees'), { type: 'WORKTREE_LIST' });
                if (missed.diffs) {
                  if (!missed.status) {
                    for (const path of Object.keys(data.openFolders)) {
                      if (!missed.files || missed.files.includes(path)) {
                        call('untracked', path);
                      }
                    }
                  }
                  for (const d of data.openDiffs) {
                    if (
                      missed.files
                      && !missed.files.some((named) => named === d.path || (named.endsWith('/') && d.path.startsWith(named)))
                    ) {
                      continue;
                    }
                    call('diffRefresh', d.tab, { path: d.path, staged: d.staged });
                  }
                }
                if (missed.status) reload('status');
              }
              return { at: 'open.shown', data: { isShown: true } };
            },
          },
        },
        shown: {
          on: {
            'commit.SHOWN': () => {},
            'commit.HIDDEN': () => ({ at: 'open.hidden', data: { isShown: false, missedChange: null } }),
            'repository.CHANGED': ({ changed }, { data, tell, child, call, reload }) => {
              if (changed.history || changed.refs) tell(child('history'), { type: 'LOG_LIST' });
              if (changed.stashes) tell(child('stashes'), { type: 'STASH_LIST' });
              if (changed.worktrees) tell(child('worktrees'), { type: 'WORKTREE_LIST' });
              if (changed.diffs) {
                if (!changed.status) {
                  for (const path of Object.keys(data.openFolders)) {
                    if (!changed.files || changed.files.includes(path)) {
                      call('untracked', path);
                    }
                  }
                }
                for (const d of data.openDiffs) {
                  if (
                    changed.files
                    && !changed.files.some((named) => named === d.path || (named.endsWith('/') && d.path.startsWith(named)))
                  ) {
                    continue;
                  }
                  call('diffRefresh', d.tab, { path: d.path, staged: d.staged });
                }
              }
              if (changed.status) reload('status');
            },
          },
        },
      },
    },
  },
});
