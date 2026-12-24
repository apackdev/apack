// The commits of what is checked out, or those that changed one file, newest first and a page at a time; and what is
// done to a commit of them.
import { given, type Read } from '@apackdev/state';
import type { HistoryCommit } from '@apackdev/git';
import { state } from '#generated/state.ts';
import type { RewriteAction } from '#features/sourceControl/be/types.ts';
import { inFolder } from '../../utils/in-folder.ts';
import { confirmPublished } from './confirmations.ts';
import { failed, type PartReport } from './reports.ts';

type Rewrite = { hash: string; action: RewriteAction; message?: string; evenIfPublished?: boolean };

type HistoryShape = {
  data: {
    directory: string;
    /** The file whose history it is, followed across its renames; `null` for all of it */
    path: string | null;
    /** Where the page being read starts: `null` for the newest */
    readFrom: string | null;
    commits: HistoryCommit[];
    /** Where the page after these starts, while there is one */
    nextPage: string | null;
    /** The commit whose message is being written anew, and that message once it was read */
    rewording: { hash: string; message: string | null } | null;
    resettingTo: string | null;
  };
  reports: PartReport;
  loads: { log: 'single' };
  calls: {
    rewrite: { readonly many: Rewrite };
    confirmRewrite: { readonly single: { rewrite: Rewrite; why: string } };
    revertCommit: { readonly many: { hash: string } };
    reset: { readonly single: { hash: string } };
  };
};

export type HistoryEvent =
  | { type: 'READ' }
  | { type: 'READ_MORE' }
  | { type: 'SHOW_FILE'; path: string }
  | { type: 'SHOW_ALL' }
  | { type: 'START_REWORD'; hash: string }
  | { type: 'CANCEL_REWORD' }
  | { type: 'REWRITE'; hash: string; action: RewriteAction; message?: string }
  | { type: 'REVERT'; hash: string }
  | { type: 'RESET_TO'; hash: string };

/** Reads the newest page of what `path` names. A load runs by itself where what it asks for changed, and else is told to */
function newest({ data, reload }: { data: Read<HistoryShape['data']>; reload(name: 'log'): void }, path = data.path) {
  if (path !== data.path) return { data: { path, readFrom: null, commits: [], nextPage: null } };
  if (data.readFrom === null) reload('log');
  return { data: { readFrom: null } };
}

export const historyState = state<HistoryShape, HistoryEvent>()({
  data: { directory: given, path: null, readFrom: null, commits: [], nextPage: null, rewording: null, resettingTo: null },
  loads: (load) => ({
    log: load('sourceControl', 'readHistory', {
      from: ['directory', 'path', 'readFrom'],
      args: ({ directory, path, readFrom }) => ({ directory, ...(path ? { path } : {}), ...(readFrom ? { cursor: readFrom } : {}) }),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        const { commits, cursor } = outcome.value;
        return { data: { commits: data.readFrom === null ? commits : [...data.commits, ...commits], nextPage: cursor ?? null } };
      },
    }),
    reword: load('sourceControl', 'readCommitMessage', {
      from: ['directory', 'rewording'],
      args: ({ directory, rewording }) => (rewording && rewording.message === null ? { directory, hash: rewording.hash } : null),
      done: (outcome, { data: { rewording }, report }) => {
        if (!outcome.ok) failed(outcome, { report });
        return { data: { rewording: outcome.ok && rewording ? { ...rewording, message: outcome.value } : null } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    rewrite: many('sourceControl', 'rewriteCommit', {
      args: inFolder,
      done: (outcome, { input, data, report, reload, call }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind !== 'published') return failed(outcome, { report });
          call('confirmRewrite', { rewrite: { ...input }, why: outcome.failure.message });
          return;
        }
        report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        return { data: { ...newest({ data, reload }).data, rewording: null } };
      },
    }),
    confirmRewrite: single({
      work: ({ why }) => confirmPublished(why, 'Rewrite here anyway'),
      done: (outcome, { input: { rewrite }, call }) => {
        if (outcome.ok && outcome.value) call('rewrite', { ...rewrite, evenIfPublished: true });
      },
    }),
    revertCommit: many('sourceControl', 'revertCommit', {
      args: inFolder,
      done: (outcome, { data, report, reload }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
        return newest({ data, reload });
      },
    }),
    reset: single('sourceControl', 'resetToCommit', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { report }) => {
        if (outcome.ok) report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        else failed(outcome, { report });
        return { data: { resettingTo: null } };
      },
    }),
  }),
  on: {
    READ: (_event, scope) => newest(scope),
    READ_MORE: (_event, { data: { nextPage } }) => (nextPage ? { data: { readFrom: nextPage } } : undefined),
    SHOW_FILE: ({ path }, scope) => newest(scope, path),
    SHOW_ALL: (_event, scope) => newest(scope, null),
    START_REWORD: ({ hash }) => ({ data: { rewording: { hash, message: null } } }),
    CANCEL_REWORD: () => ({ data: { rewording: null } }),
    REWRITE: ({ hash, action, message }, { call, report }) => {
      report({ type: 'GIT_FAILURE_OVER' });
      call('rewrite', { hash, action, ...(message === undefined ? {} : { message }) });
    },
    REVERT: ({ hash }, { call }) => {
      call('revertCommit', { hash });
    },
    RESET_TO: ({ hash }, { call }) => {
      call('reset', { hash });
      return { data: { resettingTo: hash } };
    },
  },
});
