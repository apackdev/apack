// Source control over the folder that is open: what git says of the checkout, what is moved in and out of the index,
// and the failure git gave last, whichever part asked. Each part of the panel with work of its own is a state beside
// this one: the message and the commits made with it (`composer.ts`), what was thrown away (`recovery.ts`), the log
// (`history.ts`), branches, tags and the remote (`remotes.ts`), stashes and worktrees.
import { given, type Read } from '@apackdev/state';
import type { BlameLine, FoundRepository, GitStatusFile, RepositoryChange } from '@apackdev/git';
import { withStaged, withUnstaged } from '@apackdev/git/staging';
import { surfaceStorage } from '@apackdev/sdk/fe';
import { ref } from '#generated/ref.ts';
import { state } from '#generated/fe.ts';
import type { CheckoutStatus, GitProgressDuring } from '#features/sourceControl/be/types.ts';
import { folderOf, inFolder } from '../../utils/in-folder.ts';
import { composerState, leftIn } from './composer.ts';
import { historyState } from './history.ts';
import { recoveryState } from './recovery.ts';
import { remotesState } from './remotes.ts';
import { isNothingRead, type PartReport, type Refusal } from './reports.ts';
import { stashesState } from './stashes.ts';
import { worktreesState } from './worktrees.ts';

/** What an open folder row lists: the files in it that git would list, each by its path from the top of the checkout */
export interface OpenFolder {
  files: string[];
  truncated: boolean;
}

/** A part of the panel under the changes, which a person may leave out */
export type Section = 'commits' | 'stashes' | 'worktrees';

export type CommitReport =
  /** A change to show in a tab, which git names from the top of the checkout `folder` is in */
  { type: 'OPEN_DIFF'; folder: string; path: string; isStaged: boolean } | { type: 'OPEN_FILE_TAB'; file: GitStatusFile };

export type CommitShape = {
  data: {
    isShown: boolean;
    /** Whether another panel goes by the status meanwhile, as the pull requests' does by what is checked out */
    isStatusUsed: boolean;
    /** The parts under the changes that are shown */
    sections: Section[];
  };
  reports: CommitReport;
  internal: { type: 'SECTIONS_KNOWN'; sections: Section[] };
  states: {
    closed: {};
    open: {
      data: {
        directory: string;
        /** The folder the user opened, whose repositories the picker lists: `directory`, or one it is somewhere under */
        openedDirectory: string;
        /** What git last said of the checkout: nothing before it has */
        status: CheckoutStatus | null;
        /** The changed files of that status, with those being staged or unstaged moved already */
        files: GitStatusFile[];
        /** The user waits for a status: the first one, or one they asked for */
        isStatusAwaited: boolean;
        /** Why git did not do what was asked of it last */
        failure: Refusal | null;
        /** It was the status that could not be read, so that the next one read ends the failure */
        isStatusUnread: boolean;
        blamePath: string | null;
        blame: { path: string; lines: BlameLine[] } | null;
        repositories: FoundRepository[];
        openFolders: Record<string, OpenFolder>;
        updatingSubmodule: string | null;
        progress: GitProgressDuring | null;
      };
      loads: { status: 'single'; repositories: 'single' };
      calls: {
        stage: { readonly many: { paths: string[] } };
        unstage: { readonly many: { paths: string[] } };
        trustRepository: { readonly many: { repository: string } };
        trustOwnership: 'many';
        resolveConflict: { readonly many: { path: string; strategy: 'ours' | 'theirs' } };
        resolveAllConflicts: { readonly many: { strategy: 'ours' | 'theirs' } };
        readFolder: 'each';
        speedUp: 'single';
        updateSubmodule: { readonly single: { path: string } };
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
        /** Nothing is read again while nobody looks, but a status that is used: what changed is gathered for when somebody does */
        hidden: { data: { missedChange: RepositoryChange | null } };
        shown: {};
      };
    };
  };
};

export type CommitEvent =
  | { type: 'CODE_STARTED'; directory: string; openedDirectory: string }
  | { type: 'repository.CHANGED'; changed: RepositoryChange }
  | { type: 'commit.SHOWN' }
  | { type: 'commit.HIDDEN'; isStatusUsed: boolean }
  | { type: 'commit.TOGGLE_SECTION'; section: Section }
  | { type: 'commit.SELECT_REPOSITORY'; path: string }
  | { type: 'commit.REFRESH_STATUS' }
  | { type: 'commit.VIEW_DIFF'; path: string; staged: boolean }
  | { type: 'commit.OPEN_FILE'; file: GitStatusFile }
  | { type: 'commit.STAGE_FILES'; paths: string[] }
  | { type: 'commit.UNSTAGE_FILES'; paths: string[] }
  | { type: 'commit.TOGGLE_FOLDER'; path: string }
  | { type: 'commit.UPDATE_SUBMODULE'; path: string }
  | { type: 'commit.RESOLVE_CONFLICT'; path: string; strategy: 'ours' | 'theirs' }
  | { type: 'commit.RESOLVE_ALL_CONFLICTS'; strategy: 'ours' | 'theirs' }
  | { type: 'commit.SHOW_BLAME'; path: string }
  | { type: 'commit.CLEAR_BLAME' }
  | { type: 'commit.SPEED_UP_STATUS' }
  | { type: 'commit.TRUST_REPOSITORY' }
  | { type: 'commit.TRUST_OWNERSHIP' }
  | { type: 'commit.DISMISS_ERROR' }
  | (PartReport & { from?: string });

/** Which parts are shown, as the person last chose in a window of the app */
const keptSections = {
  get: (): Section[] => {
    const kept = surfaceStorage(ref('code')).get('source-control-sections');
    return kept ? (JSON.parse(kept) as Section[]) : ['commits', 'stashes'];
  },
  set: (sections: readonly Section[]) => surfaceStorage(ref('code')).set('source-control-sections', JSON.stringify(sections)),
};

/** What is known of a checkout that git was not asked about yet */
const UNREAD: Omit<CommitShape['states']['open']['data'], 'directory' | 'openedDirectory'> = {
  status: null,
  files: [],
  isStatusAwaited: true,
  failure: null,
  isStatusUnread: false,
  blamePath: null,
  blame: null,
  repositories: [],
  openFolders: {},
  updatingSubmodule: null,
  progress: null,
};

const failedWith = ({ failure }: { readonly failure: Refusal }) => ({ data: { failure, isStatusUnread: false } });
const NO_FAILURE = { failure: null, isStatusUnread: false };

/** One change for two: files are named only where both name theirs, a change that names none being of any file */
function bothChanges(one: Read<RepositoryChange> | null, other: Read<RepositoryChange>): Read<RepositoryChange> {
  if (!one) return other;
  const diffs = one.diffs || other.diffs;
  const isNamed = [one, other].every((change) => !change.diffs || change.files !== undefined);
  return {
    status: one.status || other.status,
    diffs,
    history: one.history || other.history,
    stashes: one.stashes || other.stashes,
    refs: one.refs || other.refs,
    worktrees: one.worktrees || other.worktrees,
    ...(diffs && isNamed && { files: [...new Set([...(one.files ?? []), ...(other.files ?? [])])] }),
  };
}

export const commitState = state<CommitShape, CommitEvent>()({
  data: { isShown: false, isStatusUsed: false, sections: [] },
  initial: 'closed',
  setup: ({ raise }) => {
    raise({ type: 'SECTIONS_KNOWN', sections: keptSections.get() });
  },
  internal: {
    SECTIONS_KNOWN: ({ sections }) => ({ data: { sections } }),
  },
  on: {
    CODE_STARTED: ({ directory, openedDirectory }) =>
      directory ? { at: 'open', data: { directory, openedDirectory, ...UNREAD } } : { at: 'closed' },
    'commit.SHOWN': () => ({ data: { isShown: true } }),
    'commit.HIDDEN': ({ isStatusUsed }) => ({ data: { isShown: false, isStatusUsed } }),
    'commit.TOGGLE_SECTION': ({ section }, { data }) => {
      const sections = data.sections.includes(section) ? data.sections.filter((one) => one !== section) : [...data.sections, section];
      keptSections.set(sections);
      return { data: { sections } };
    },
    'commit.SELECT_REPOSITORY': ({ path }, { tell }) => {
      tell('code', { type: 'SELECT_REPOSITORY', path });
    },
  },
  states: {
    closed: {},
    open: {
      initial: (data) => (data.isShown ? 'shown' : 'hidden'),
      data: { directory: given, openedDirectory: given, ...UNREAD },
      starts: (start) => ({
        composer: start(composerState, { given: leftIn }),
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
          done: (outcome, { data, snapshot: { pending }, call }) => {
            if (!outcome.ok) return { data: { failure: outcome.failure, isStatusUnread: true, isStatusAwaited: false } };
            const status = outcome.value;
            const folders = new Set(status.files.filter((file) => file.isDirectory).map((file) => file.path));
            const stillOpen = Object.entries(data.openFolders).filter(([path]) => folders.has(path));
            for (const [path] of stillOpen) call('readFolder', path);
            const isFailureOver = data.isStatusUnread || isNothingRead(data.failure);
            return {
              data: {
                status,
                // One read before a write under way landed would put back what that write moves
                files: pending.stage + pending.unstage > 0 ? data.files : status.files,
                openFolders: Object.fromEntries(stillOpen),
                isStatusAwaited: false,
                ...(isFailureOver && NO_FAILURE),
              },
            };
          },
        }),
        repositories: load('sourceControl', 'findRepositories', {
          from: ['openedDirectory'],
          args: ({ openedDirectory }) => ({ under: openedDirectory }),
          done: (outcome) => (outcome.ok ? { data: { repositories: outcome.value.repositories } } : failedWith(outcome)),
        }),
        blame: load('sourceControl', 'readBlame', {
          from: ['directory', 'blamePath'],
          args: ({ directory, blamePath: path }) => (path ? { directory, path } : null),
          done: (outcome, { data: { blamePath: path } }) => {
            if (!outcome.ok) return { data: { blame: null, ...failedWith(outcome).data } };
            return { data: { blame: path === null ? null : { path, lines: outcome.value } } };
          },
        }),
      }),
      calls: ({ single, each, many }) => ({
        stage: many('sourceControl', 'stage', {
          args: inFolder,
          done: (outcome, { snapshot: { pending }, reload }) => {
            if (pending.stage + pending.unstage === 0) reload('status');
            return outcome.ok ? undefined : failedWith(outcome);
          },
        }),
        unstage: many('sourceControl', 'unstage', {
          args: inFolder,
          done: (outcome, { snapshot: { pending }, reload }) => {
            if (pending.stage + pending.unstage === 0) reload('status');
            return outcome.ok ? undefined : failedWith(outcome);
          },
        }),
        trustRepository: many('sourceControl', 'trustRepository', {
          args: inFolder,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return failedWith(outcome);
            reload('status');
            return { data: NO_FAILURE };
          },
        }),
        trustOwnership: many('sourceControl', 'trustOwnership', {
          args: folderOf,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return failedWith(outcome);
            reload('status');
            return { data: NO_FAILURE };
          },
        }),
        resolveConflict: many('sourceControl', 'resolveConflict', {
          args: inFolder,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return failedWith(outcome);
            reload('status');
          },
        }),
        resolveAllConflicts: many('sourceControl', 'resolveAllConflicts', {
          args: inFolder,
          done: (outcome, { reload }) => {
            if (!outcome.ok) return failedWith(outcome);
            reload('status');
          },
        }),
        readFolder: each('sourceControl', 'readUntracked', {
          whenPending: 'restart',
          args: (path, { directory }) => ({ directory, path }),
          done: (outcome, { key, data }) => {
            if (!outcome.ok) return failedWith(outcome);
            return key in data.openFolders ? { data: { openFolders: { ...data.openFolders, [key]: outcome.value } } } : undefined;
          },
        }),
        speedUp: single('sourceControl', 'speedUpStatus', {
          whenPending: 'restart',
          args: folderOf,
          done: (outcome, { data: { status } }) => {
            if (!outcome.ok) return failedWith(outcome);
            return { data: { status: status && { ...status, slowStatus: undefined } } };
          },
        }),
        updateSubmodule: single('sourceControl', 'updateSubmodule', {
          args: inFolder,
          progress: (updates) => ({ data: { progress: updates.at(-1) ?? null } }),
          done: (outcome, { data: { progress } }) => ({
            data: {
              updatingSubmodule: null,
              ...(progress?.during === 'submodule' && { progress: null }),
              ...(!outcome.ok && failedWith(outcome).data),
            },
          }),
        }),
      }),
      on: {
        CODE_STARTED: ({ directory, openedDirectory }, { data, tell, child, reload }) => {
          if (!directory) return { at: 'closed' };
          if (directory !== data.directory) return { at: 'open', data: { directory, openedDirectory, ...UNREAD } };
          // The same folder again, as after a reconnect: what it holds stays, and everything is read again
          tell(child('stashes'), { type: 'READ' });
          tell(child('worktrees'), { type: 'READ' });
          tell(child('remotes'), { type: 'READ' });
          tell(child('history'), { type: 'READ' });
          reload('status');
          if (openedDirectory === data.openedDirectory) reload('repositories');
          return { data: { isStatusAwaited: true, openedDirectory } };
        },
        'commit.REFRESH_STATUS': (_event, { reload }) => {
          reload('status');
          return { data: { isStatusAwaited: true } };
        },
        'commit.VIEW_DIFF': ({ path, staged }, { data, report }) => {
          report({ type: 'OPEN_DIFF', folder: data.directory, path, isStaged: staged });
        },
        'commit.OPEN_FILE': ({ file }, { report }) => {
          report({ type: 'OPEN_FILE_TAB', file });
        },
        'commit.STAGE_FILES': ({ paths }, { data, call }) => {
          call('stage', { paths });
          return { data: { files: withStaged([...data.files], paths) } };
        },
        'commit.UNSTAGE_FILES': ({ paths }, { data, call }) => {
          call('unstage', { paths });
          return { data: { files: withUnstaged([...data.files], paths) } };
        },
        'commit.TOGGLE_FOLDER': ({ path }, { data: { openFolders }, cancel, call }) => {
          if (path in openFolders) {
            cancel('readFolder', path);
            return { data: { openFolders: Object.fromEntries(Object.entries(openFolders).filter(([open]) => open !== path)) } };
          }
          call('readFolder', path);
          return { data: { openFolders: { ...openFolders, [path]: { files: [], truncated: false } } } };
        },
        'commit.UPDATE_SUBMODULE': ({ path }, { snapshot: { pending }, call }) => {
          if (pending.updateSubmodule) return;
          call('updateSubmodule', { path });
          return { data: { updatingSubmodule: path, ...NO_FAILURE } };
        },
        'commit.RESOLVE_CONFLICT': ({ path, strategy }, { call }) => {
          call('resolveConflict', { path, strategy });
        },
        'commit.RESOLVE_ALL_CONFLICTS': ({ strategy }, { call }) => {
          call('resolveAllConflicts', { strategy });
        },
        'commit.SHOW_BLAME': ({ path }) => ({ data: { blamePath: path, blame: { path, lines: [] } } }),
        'commit.CLEAR_BLAME': () => ({ data: { blamePath: null, blame: null } }),
        'commit.SPEED_UP_STATUS': (_event, { call }) => {
          call('speedUp');
        },
        'commit.TRUST_REPOSITORY': (_event, { data: { failure }, call }) => {
          if (failure?.trust) call('trustRepository', { repository: failure.trust.repository });
        },
        'commit.TRUST_OWNERSHIP': (_event, { data: { failure }, call }) => {
          if (failure?.ownership) call('trustOwnership');
        },
        'commit.DISMISS_ERROR': () => ({ data: NO_FAILURE }),

        GIT_FAILED: failedWith,
        GIT_FAILURE_OVER: () => ({ data: NO_FAILURE }),
        PROGRESSED: ({ progress }) => ({ data: { progress } }),
        PROGRESS_OVER: ({ during }, { data: { progress } }) => (progress?.during === during ? { data: { progress: null } } : undefined),
        UNDOABLE_WRITTEN: ({ after }, { tell, child }) => {
          tell(child('recovery'), { type: 'WRITTEN', after });
        },
        MESSAGE_USED: ({ message }, { tell, child }) => {
          tell(child('composer'), { type: 'USED', message });
        },
        STATUS_MOVED: (_event, { reload }) => {
          reload('status');
        },
        HISTORY_MOVED: (_event, { tell, child }) => {
          tell(child('history'), { type: 'READ' });
        },
      },
      states: {
        hidden: {
          data: { missedChange: null },
          on: {
            'commit.HIDDEN': ({ isStatusUsed }, { data: { missedChange }, raise }) => {
              if (isStatusUsed && missedChange) raise({ type: 'repository.CHANGED', changed: missedChange });
              return { data: { isStatusUsed } };
            },
            'commit.SHOWN': (_event, { data: { missedChange }, raise }) => {
              if (missedChange) raise({ type: 'repository.CHANGED', changed: missedChange });
              return { at: 'open.shown', data: { isShown: true } };
            },
            'repository.CHANGED': ({ changed }, { data, reload }) => {
              const missedChange = bothChanges(data.missedChange, changed);
              if (!data.isStatusUsed || !changed.status) return { data: { missedChange } };
              reload('status');
              return { data: { missedChange: { ...missedChange, status: false } } };
            },
          },
        },
        shown: {
          on: {
            'commit.SHOWN': () => {},
            'commit.HIDDEN': ({ isStatusUsed }) => ({ at: 'open.hidden', data: { isShown: false, isStatusUsed, missedChange: null } }),
            'repository.CHANGED': ({ changed }, { data, tell, child, call, reload }) => {
              if (changed.history || changed.refs) tell(child('history'), { type: 'READ' });
              if (changed.refs) tell(child('remotes'), { type: 'READ' });
              if (changed.stashes) tell(child('stashes'), { type: 'READ' });
              if (changed.worktrees) tell(child('worktrees'), { type: 'READ' });
              // A status read lists the open folders again itself
              if (changed.status) reload('status');
              else if (changed.diffs) {
                for (const path of Object.keys(data.openFolders)) {
                  if (!changed.files || changed.files.includes(path)) call('readFolder', path);
                }
              }
            },
          },
        },
      },
    },
  },
});
