// The branches and tags, what is pushed and pulled, and the merges and rebases that begin at a branch.
import { given, type Read } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';
import type { MergePreview, OperationMove } from '@apackdev/git';
import { formatCount } from '@apackdev/ui/format';
import { state } from '#generated/fe.ts';
import type { Branches, StartableOperation } from '#features/sourceControl/be/types.ts';
import { folderOf, inFolder } from '../../utils/in-folder.ts';
import { failed, progressed, type PartReport } from './reports.ts';

/** How many commits there were to push or to pull as it began, for what is said once it is done. `null` publishes the branch */
type Synced = { commits: number | null };

/** A push or a pull that was refused for want of a sign-in, to be run again once there is one */
type Interrupted = Synced & { during: 'push' | 'pull' };

type RemotesShape = {
  data: {
    directory: string;
    branches: string[];
    tags: NonNullable<Branches['tags']>;
    standing: Branches['standing'];
    /** The names of the remotes there are, once they are known */
    remotes: string[] | null;
    /** The branch asked about, and what merging it in would do once that is known */
    mergePreview: { target: string; preview: MergePreview | null } | null;
    tagBusy: string | null;
  };
  reports: PartReport;
  loads: { branches: 'single' };
  calls: {
    push: { readonly single: Synced };
    pull: { readonly single: Synced };
    checkout: { readonly single: { branch: string } };
    createBranch: { readonly single: { branch: string } };
    renameBranch: { readonly many: { name: string; to: string } };
    signIn: { readonly single: { host: string; interrupted?: Interrupted } };
    startOperation: { readonly single: { kind: StartableOperation; target: string } };
    moveOperation: { readonly single: { move: OperationMove } };
    createTag: { readonly many: { name: string; commit?: string } };
    pushTag: { readonly single: { name: string } };
    deleteTag: { readonly single: { name: string } };
  };
};

export type RemotesEvent =
  | { type: 'READ' }
  | { type: 'PREVIEW_MERGE'; target: string }
  | ({ type: 'PUSH' } & Synced)
  | { type: 'STOP_PUSH' }
  | ({ type: 'PULL' } & Synced)
  | { type: 'CHECKOUT'; branch: string }
  | { type: 'CREATE_BRANCH'; branch: string }
  | { type: 'RENAME_BRANCH'; name: string; to: string }
  | { type: 'SET_UP_SIGN_IN'; host: string; interrupted?: Interrupted }
  | { type: 'START_OPERATION'; kind: StartableOperation; target: string }
  | { type: 'MOVE_OPERATION'; move: OperationMove }
  | { type: 'CREATE_TAG'; name: string; commit?: string }
  | { type: 'PUSH_TAG'; name: string }
  | { type: 'DELETE_TAG'; name: string };

/** What merging something in would do, to be said before it is, once that is known */
export function foretell(preview: Read<MergePreview> | null | undefined): string | undefined {
  switch (preview?.kind) {
    case 'fast-forward':
      return 'fast-forward';
    case 'clean':
      return 'no conflicts';
    case 'conflicts':
      return `conflicts in ${preview.files.join(', ')}`;
    case 'up-to-date':
      return 'already up to date';
    default:
      return undefined;
  }
}

/** Says what a push or a pull came to, which nothing else of the panel may show */
function sayDone(what: 'Pushed' | 'Pulled', { commits }: Synced, nothing: string) {
  if (commits === null) notify({ kind: 'success', title: 'Branch published' });
  else if (commits === 0) notify({ kind: 'info', title: nothing });
  else notify({ kind: 'success', title: `${what} ${formatCount(commits, 'commit')}` });
}

export const remotesState = state<RemotesShape, RemotesEvent>()({
  data: { directory: given, branches: [], tags: [], standing: {}, remotes: null, mergePreview: null, tagBusy: null },
  loads: (load) => ({
    branches: load('sourceControl', 'readBranches', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        const { branches, standing, tags = [], remotes = null } = outcome.value;
        return { data: { branches, standing, tags, remotes } };
      },
    }),
    mergePreview: load('sourceControl', 'previewMerge', {
      from: ['directory', 'mergePreview'],
      args: ({ directory, mergePreview }) => (mergePreview && !mergePreview.preview ? { directory, target: mergePreview.target } : null),
      done: (outcome, { data: { mergePreview }, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        return { data: { mergePreview: mergePreview && { ...mergePreview, preview: outcome.value } } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    push: single('sourceControl', 'push', {
      args: (_input, data) => folderOf(data),
      progress: progressed,
      done: (outcome, { input, report }) => {
        report({ type: 'PROGRESS_OVER', during: 'push' });
        if (outcome.ok) return sayDone('Pushed', input, 'Nothing to push');
        failed(outcome, { report });
        notify({ kind: 'error', title: outcome.failure.message });
      },
    }),
    pull: single('sourceControl', 'pull', {
      args: (_input, data) => folderOf(data),
      progress: progressed,
      done: (outcome, { input, report }) => {
        report({ type: 'PROGRESS_OVER', during: 'pull' });
        if (outcome.ok) return sayDone('Pulled', input, 'Already up to date');
        failed(outcome, { report });
        notify({ kind: 'error', title: outcome.failure.message });
      },
    }),
    checkout: single('sourceControl', 'checkout', {
      whenPending: 'restart',
      args: inFolder,
      progress: progressed,
      done: (outcome, { report, reload }) => {
        report({ type: 'PROGRESS_OVER', during: 'checkout' });
        if (outcome.ok) reload('branches');
        else failed(outcome, { report });
      },
    }),
    createBranch: single('sourceControl', 'createBranch', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (outcome.ok) reload('branches');
        else failed(outcome, { report });
      },
    }),
    renameBranch: many('sourceControl', 'renameBranch', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'HISTORY_MOVED' });
        reload('branches');
      },
    }),
    signIn: single('sourceControl', 'setUpSignIn', {
      whenPending: 'restart',
      args: ({ host, interrupted }, { directory }) => ({ directory, host, during: interrupted?.during }),
      done: (outcome, { input: { interrupted }, snapshot: { pending }, call, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'GIT_FAILURE_OVER' });
        if (interrupted && !pending[interrupted.during]) call(interrupted.during, { commits: interrupted.commits });
      },
    }),
    startOperation: single('sourceControl', 'startOperation', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        report({ type: 'HISTORY_MOVED' });
      },
    }),
    moveOperation: single('sourceControl', 'moveOperation', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report }) => (outcome.ok ? undefined : failed(outcome, { report })),
    }),
    createTag: many('sourceControl', 'createTag', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'HISTORY_MOVED' });
        reload('branches');
      },
    }),
    pushTag: single('sourceControl', 'pushTag', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { input: { name }, report }) => {
        if (outcome.ok) notify({ kind: 'success', title: `Pushed tag ${name}` });
        else failed(outcome, { report });
        return { data: { tagBusy: null } };
      },
    }),
    deleteTag: single('sourceControl', 'deleteTag', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (outcome.ok) {
          report({ type: 'HISTORY_MOVED' });
          reload('branches');
        } else failed(outcome, { report });
        return { data: { tagBusy: null } };
      },
    }),
  }),
  on: {
    READ: (_event, { reload }) => {
      reload('branches');
    },
    PREVIEW_MERGE: ({ target }) => ({ data: { mergePreview: { target, preview: null } } }),
    PUSH: ({ commits }, { call }) => {
      call('push', { commits });
    },
    STOP_PUSH: (_event, { snapshot, cancel, report }) => {
      if (!snapshot.pending.push) return;
      cancel('push');
      report({ type: 'PROGRESS_OVER', during: 'push' });
      notify({ kind: 'info', title: 'Push stopped' });
    },
    PULL: ({ commits }, { call }) => {
      call('pull', { commits });
    },
    CHECKOUT: ({ branch }, { cancel, call, report }) => {
      cancel('createBranch');
      report({ type: 'PROGRESS_OVER', during: 'checkout' });
      call('checkout', { branch });
    },
    CREATE_BRANCH: ({ branch }, { cancel, call, report }) => {
      cancel('checkout');
      report({ type: 'GIT_FAILURE_OVER' });
      report({ type: 'PROGRESS_OVER', during: 'checkout' });
      call('createBranch', { branch });
    },
    RENAME_BRANCH: ({ name, to }, { call }) => {
      call('renameBranch', { name, to });
    },
    SET_UP_SIGN_IN: ({ host, interrupted }, { call }) => {
      call('signIn', { host, interrupted });
    },
    START_OPERATION: ({ kind, target }, { call, report }) => {
      report({ type: 'GIT_FAILURE_OVER' });
      call('startOperation', { kind, target });
    },
    MOVE_OPERATION: ({ move }, { call, report }) => {
      report({ type: 'GIT_FAILURE_OVER' });
      call('moveOperation', { move });
    },
    CREATE_TAG: ({ name, commit }, { call }) => {
      call('createTag', { name, commit });
    },
    PUSH_TAG: ({ name }, { cancel, call }) => {
      cancel('deleteTag');
      call('pushTag', { name });
      return { data: { tagBusy: name } };
    },
    DELETE_TAG: ({ name }, { cancel, call }) => {
      cancel('pushTag');
      call('deleteTag', { name });
      return { data: { tagBusy: name } };
    },
  },
});
