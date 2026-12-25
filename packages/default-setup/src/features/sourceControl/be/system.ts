// Follows the repository of the folder the Code surface shows: turns what may be a change into one announcement of
// which parts of it changed, and fetches by itself when the settings ask for that. What is done to a repository is a
// command (`commands.ts`), which tells this what it wrote.
import { given, type Read } from '@apackdev/state';
import { changedAnything, type RepositoryChange } from '@apackdev/git';
import type { IncomingOnlyEventsOf } from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { setDebugEnabled } from '@apackdev/sdk/events';
import { checkOpenFiles } from '#features/code/be/open-files.ts';
import { settingsOf } from '#generated/settings.ts';
import { state } from '#generated/state.ts';
import { GIT_COMMAND_LOG, openGitWatcher, type AppGitRepository } from './app-git-repository.ts';
import type { Contract } from './contract.ts';
import { holdRepository, repositoryOf } from './repositories.ts';
import { watchRepository, type RepositoryWatch } from './watch.ts';
import type { SystemOf } from '@apackdev/sdk/define';

/** One check of the repository for what differs from the last */
export interface Check {
  /** It follows a write made here. Its status is announced whatever the check finds: the window that wrote waits to show it */
  afterWrite: boolean;
  /** Nothing says what changed, as a file event does, so the whole repository is read again */
  everything: boolean;
  /** This is a moment git's index may be written at */
  mayWriteIndex: boolean;
}

/** For a file event, whose repository has noted what changed */
const HINT: Check = { afterWrite: false, everything: false, mayWriteIndex: false };

const both = (one: Read<Check>, other: Read<Check> | null): Check => ({
  afterWrite: one.afterWrite || (other?.afterWrite ?? false),
  everything: one.everything || (other?.everything ?? false),
  mayWriteIndex: one.mayWriteIndex || (other?.mayWriteIndex ?? false),
});

export interface ShownFolder {
  directory: string;
  /** What follows the check that is running */
  next: Check | null;
  /**
   * Whether a changed status was announced and no window has asked for it since. Every window showing the repository
   * asks when it hears that, so none asking means none is showing it: a hint that arrives then is `owed`, and git is
   * asked when a window next does
   */
  unasked: boolean;
  owed: Check | null;
}

type SourceControlShape = {
  internal: { type: 'NOTED' } | { type: 'FETCH_DUE' } | { type: 'OUTDATED' } | { type: 'CHECKED'; changed: RepositoryChange };
  states: {
    closed: {};
    open: {
      data: ShownFolder;
      arms: { written: 'single' };
      calls: {
        checkWatches: { many: { directory: string; byWindow: boolean } };
        fetchIfDue: { single: string };
        fetch: { single: string };
      };
      states: {
        idle: {};
        checking: { data: { check: Check } };
      };
    };
  };
};

/** A folder as it is first shown: nothing is waiting to be checked, and nothing was announced that nobody asked for */
const firstShown = (directory: string): ShownFolder => ({ directory, next: null, unasked: false, owed: null });

const shows = (directory: string | null): { at: 'closed' } | { at: 'open'; data: ShownFolder } =>
  directory === null ? { at: 'closed' } : { at: 'open', data: firstShown(directory) };

type Now = { readonly data: Read<ShownFolder>; readonly snapshot: { readonly at: string } };
type Step = { data: Partial<ShownFolder> } | { at: 'open.checking'; data: Partial<ShownFolder> & { check: Check } };

/** Checks at once, or, while a check runs, once more after it; `also` changes with that */
const checks = (check: Check, { data, snapshot }: Now, also: Partial<ShownFolder> = {}): Step =>
  snapshot.at === 'open.checking' ? { data: { ...also, next: both(check, data.next) } } : { at: 'open.checking', data: { ...also, check } };

/**
 * Checks for what may have changed, unless no window is there to hear it. A window that gained focus is somebody
 * looking, whatever it has asked for. Put off, it is checked when a window next asks, which is no moment chosen to
 * write the index at
 */
const checksIfSeen = (check: Check, byWindow: boolean, now: Now): Step =>
  now.data.unasked && !byWindow ? { data: { owed: { ...both(check, now.data.owed), mayWriteIndex: false } } } : checks(check, now);

const settings = () => settingsOf('sourceControl').get();

/** Off unless the setting asks for it, whatever the build: a status runs for most file events */
function logCommandsAsSet(): void {
  setDebugEnabled(GIT_COMMAND_LOG, settings().logGitCommands);
}

const fetchAsSet = (repository: AppGitRepository) =>
  repository.setFetchConfig(settings().autoFetchRemote, settings().autoFetchIntervalSeconds);

/** What a running system has open of each folder it shows */
const opened = new Map<string, { repository: AppGitRepository; watch: RepositoryWatch }>();

/** Whether what is open is still what others are given: not once git was set to another one, or could not be used */
const isCurrent = (directory: string): boolean => opened.get(directory)?.repository === repositoryOf(directory);

const EVERYTHING: RepositoryChange = { status: true, diffs: true, history: true, stashes: true, worktrees: true, refs: true };

type SourceControlEvent = IncomingOnlyEventsOf<Contract> | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' }>;

export const sourceControlSystem: SystemOf<Contract, SourceControlShape> = state<SourceControlShape, SourceControlEvent>()({
  initial: 'closed',
  setup: logCommandsAsSet,
  on: {
    FOLDER_SHOWN: ({ directory }) => shows(directory),
    FEATURE_SETTINGS_UPDATED: logCommandsAsSet,
  },
  states: {
    closed: {},
    open: {
      data: { ...firstShown(''), directory: given },
      initial: 'idle',
      setup: ({ data: { directory }, raise }) => {
        const { repository, release } = holdRepository(directory);
        fetchAsSet(repository);
        repository.whenFetchDue(() => raise({ type: 'FETCH_DUE' }));
        const watch = watchRepository(openGitWatcher(directory), repository, () => raise({ type: 'NOTED' }));
        const own = { repository, watch };
        opened.set(directory, own);
        return () => {
          if (opened.get(directory) === own) opened.delete(directory);
          watch.stop();
          repository.whenFetchDue(undefined);
          void release();
        };
      },
      arms: ({ single }) => ({
        // Writes that arrive together are checked as one, once they have
        written: single({
          after: 150,
          expired: ({ data, snapshot }) => checks({ afterWrite: true, everything: true, mayWriteIndex: false }, { data, snapshot }),
        }),
      }),
      calls: ({ single, many }) => ({
        // Whether the watches could be brought in line or not, git says what differs
        checkWatches: many({
          work: ({ directory }) => opened.get(directory)?.watch.check(),
          done: (_outcome, { input: { byWindow }, data, snapshot, call }) => {
            // Somebody has come back to the repository, which is when what the remote has is worth knowing
            call('fetchIfDue', data.directory);
            // A check no window asked for follows a terminal's command or an agent's turn: the moment least likely to
            // have another git running, so the one at which git's index may be written
            return checksIfSeen({ afterWrite: false, everything: true, mayWriteIndex: !byWindow }, byWindow, { data, snapshot });
          },
        }),
        fetchIfDue: single({
          work: async (directory) => {
            const repository = repositoryOf(directory);
            if (!repository) return false;
            const wasSuspended = repository.isAutoFetchSuspended;
            const hasFetched = await repository.fetchIfDue();
            // What a fetch brought is one thing to check for. That fetching has stopped, or started again, is another
            return hasFetched || repository.isAutoFetchSuspended !== wasSuspended;
          },
          done: (outcome, { data, snapshot }) => (outcome.ok && outcome.value ? checksIfSeen(HINT, false, { data, snapshot }) : undefined),
        }),
        // Fetched or not, the windows are shown the repository as after a write here, one of theirs having asked for it
        fetch: single({
          whenPending: 'restart',
          work: async (directory, { signal }) => {
            await repositoryOf(directory)?.fetch(signal);
          },
          done: (_outcome, { arm }) => {
            arm('written');
          },
        }),
      }),
      on: {
        FOLDER_SHOWN: ({ directory }, { data }) => (directory === data.directory ? undefined : shows(directory)),
        CHECK: ({ byWindow }, { data: { directory }, call, raise }) => {
          if (isCurrent(directory)) call('checkWatches', { directory, byWindow });
          else raise({ type: 'OUTDATED' });
        },
        WRITTEN: ({ directory }, { data, arm }) => {
          if (directory === data.directory) arm('written');
        },
        STATUS_ASKED: ({ directory }, { data, snapshot }) => {
          if (directory !== data.directory) return;
          if (!isCurrent(directory)) return shows(directory);
          const { owed } = data;
          // What was put off is checked now, for the windows that did not ask as well as the one that did
          return owed ? checks({ ...owed }, { data, snapshot }, { unasked: false, owed: null }) : { data: { unasked: false } };
        },
        FETCH_IF_DUE: ({ directory }, { data, call }) => {
          if (directory === data.directory) call('fetchIfDue', directory);
        },
        FETCH: ({ directory }, { data, call }) => {
          if (directory === data.directory) call('fetch', directory);
        },
        FEATURE_SETTINGS_UPDATED: (_event, { data, snapshot, call, raise }) => {
          logCommandsAsSet();
          const repository = repositoryOf(data.directory);
          if (!repository || !isCurrent(data.directory)) {
            raise({ type: 'OUTDATED' });
            return;
          }
          const wasSuspended = repository.isAutoFetchSuspended;
          fetchAsSet(repository);
          if (!wasSuspended || repository.isAutoFetchSuspended) return;
          // Fetching had stopped and its settings changed, which starts it over: the repository is checked, which says
          // so to the windows showing it, and fetched if a fetch is due
          call('fetchIfDue', data.directory);
          return checksIfSeen({ afterWrite: false, everything: true, mayWriteIndex: true }, false, { data, snapshot });
        },
      },
      internal: {
        NOTED: (_event, { data, snapshot }) => checksIfSeen(HINT, false, { data, snapshot }),
        FETCH_DUE: (_event, { data, call }) => {
          call('fetchIfDue', data.directory);
        },
        // Every window reads it again, with the git there is now
        OUTDATED: (_event, { data: { directory }, broadcast }) => {
          broadcast('code', { type: 'repository.CHANGED', directory, changed: EVERYTHING });
          return { at: 'open', data: { ...firstShown(directory), unasked: true } };
        },
      },
      states: {
        idle: {},
        checking: {
          data: { check: given },
          run: async ({ data: { directory, check }, outside, raise }) => {
            const repository = repositoryOf(directory);
            if (!repository) return { at: 'open.idle' };
            const found = await outside(() =>
              repository.refreshSnapshot(check.everything ? 'everything' : 'noted', { refreshIndex: check.mayWriteIndex }),
            );
            raise({ type: 'CHECKED', changed: check.afterWrite ? { ...found, status: true } : found });
          },
          failed: (_error, { data }) => (data.next ? { at: 'open.checking', data: { check: data.next, next: null } } : { at: 'open.idle' }),
          internal: {
            // What differs, and nothing where nothing does: staging a file moves no commit, so it asks nobody for the
            // log again, and the file event a write causes is not announced a second time
            CHECKED: ({ changed }, { data, broadcast }) => {
              if (changedAnything(changed)) {
                broadcast('code', { type: 'repository.CHANGED', directory: data.directory, changed });
                // A checkout, a pull or a discard writes files that may be open in an editor
                checkOpenFiles();
              }
              const unasked = changed.status || data.unasked;
              return data.next
                ? { at: 'open.checking', data: { check: data.next, next: null, unasked } }
                : { at: 'open.idle', data: { unasked } };
            },
          },
        },
      },
    },
  },
});

export default sourceControlSystem;
