// A change open in a tab of this window: a file's own in the working tree, whose right side is the file and is edited in
// place, or a pull request's, which is between two commits and only read.
import type { RepositoryChange } from '@apackdev/git';
import { given } from '@apackdev/state';
import { state } from '#generated/fe.ts';
import type { GitDiff, GitFailure } from '#features/sourceControl/be/types.ts';
import type { PRFileDiffWhere } from '#features/pullRequests/be/types.ts';
import { afterRead, afterSave, marked, textRead, type EditedText, type TextEvent, type TextReport } from './edited-text.ts';
import { keepText } from './kept-texts.ts';

export type DiffReport =
  | TextReport
  /** Git would not read it when it was opened, which its tab says too, or would not do what `title` says with it */
  | { type: 'DIFF_FAILED'; title?: string; failure: { message: string } & Partial<GitFailure> };

type DiffShape = {
  data: {
    /** Its tab's */
    id: string;
    /** The folder it is of, whose checkout git names the file in */
    folder: string;
    path: string;
    isStaged: boolean;
    /** Nothing until it was read */
    diff: GitDiff | undefined;
    /** The file as its right side, where that is text to edit, or was when something was typed into it, maybe before it was read */
    text: EditedText | undefined;
    /** The pieces staged or unstaged since it was read, which it still lists */
    applied: string[];
    /** Why it could not be read as it is now */
    failure: string | undefined;
  };
  reports: DiffReport;
  arms: { refreshed: 'single' };
  calls: {
    read: 'single';
    hunk: { readonly single: string };
    resolve: { readonly single: 'ours' | 'theirs' };
    write: { readonly many: string };
  };
};

export type DiffEvent =
  | TextEvent
  /** It is opened again, or tried again once it could not be read */
  | { type: 'READ' }
  /** Something changed in the repository of its folder */
  | { type: 'CHANGED'; changed: RepositoryChange }
  /** Stages one piece of it, or unstages it where the change is staged */
  | { type: 'APPLY_HUNK'; hunk: string }
  /** Takes one side of a file that both sides of a merge changed */
  | { type: 'RESOLVE'; strategy: 'ours' | 'theirs' };

/** Whether a change of the repository is one of this file's, or of a folder it is in, which git names with a slash at its end */
const isOf = ({ diffs, files }: RepositoryChange, path: string): boolean =>
  diffs && (!files || files.some((named) => named === path || (named.endsWith('/') && path.startsWith(named))));

/** The file as its right side, where that is text to edit: of a staged change it is the index, and of what is no text it is what stands for it */
const fileTextOf = ({ staged, isImage, isOtherEncoding, modifiedContent }: GitDiff): string | undefined =>
  staged || isImage || isOtherEncoding || modifiedContent.includes('\0') ? undefined : modifiedContent;

export const diffState = state<DiffShape, DiffEvent>()({
  data: { id: given, folder: given, path: given, isStaged: given, diff: undefined, text: given, applied: [], failure: undefined },
  run: ({ call }) => {
    call('read');
  },
  loads: (load) => ({
    textKept: load({
      from: ['id', 'folder', 'path', 'isStaged', 'text'],
      args: ({ id, folder, path, isStaged, text }) => ({ tab: { kind: 'diff' as const, id, folder, path, isStaged }, text }),
      work: ({ tab, text }) => keepText(tab, text),
      done: () => {},
    }),
  }),
  arms: ({ single }) => ({
    /** For as long as it is said that the text shown was replaced by the disk's */
    refreshed: single({ after: 3000, expired: () => {} }),
  }),
  calls: ({ single, many }) => ({
    read: single('sourceControl', 'readDiff', {
      whenPending: 'restart',
      args: ({ folder, path, isStaged }) => ({ directory: folder, path, staged: isStaged }),
      done: (outcome, { data, snapshot, report }) => {
        // It may be from before what is being saved, or from after it, and is read again once that has ended
        if (snapshot.pending.write) return;
        if (!outcome.ok) {
          if (!data.diff) report({ type: 'DIFF_FAILED', failure: outcome.failure });
          return { data: { failure: outcome.failure.message } };
        }
        const diff = outcome.value;
        const text = marked(data.text, afterRead(data.text, fileTextOf(diff)), report);
        return { data: { diff, text, applied: [], failure: undefined } };
      },
    }),
    hunk: single('sourceControl', 'applyHunk', {
      whenPending: 'restart',
      args: (hunk, { folder, path, isStaged }) => ({ directory: folder, path, staged: isStaged, hunk }),
      done: (outcome, { input: hunk, data, report }) => {
        if (outcome.ok) return { data: { applied: [...data.applied, hunk] } };
        const title = `Couldn't ${data.isStaged ? 'unstage' : 'stage'} a change in ${data.path}`;
        report({ type: 'DIFF_FAILED', title, failure: outcome.failure });
      },
    }),
    resolve: single('sourceControl', 'resolveConflict', {
      args: (strategy, { folder, path }) => ({ directory: folder, path, strategy }),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) report({ type: 'DIFF_FAILED', title: `Couldn't resolve the conflict in ${data.path}`, failure: outcome.failure });
      },
    }),
    /** One after the other, so the disk ends with what was saved last */
    write: many('code', 'writeFile', {
      concurrency: 1,
      args: (content, { folder, path }) => ({ path, content, checkoutOf: folder }),
      done: (outcome, { input: content, data, report, call }) => {
        call('read');
        return { data: { text: afterSave(data.text!, content, outcome.ok ? undefined : outcome.failure.message, report) } };
      },
    }),
  }),
  on: {
    TYPED: ({ text }, { data, report }) => {
      if (data.text) return { data: { text: marked(data.text, { ...data.text, text }, report) } };
    },
    SAVE: (_event, { data, call }) => {
      if (data.text) call('write', data.text.text);
    },
    TAKE_FROM_DISK: (_event, { data, snapshot, report, arm, call }) => {
      // What is being saved is what the disk has in a moment
      if (!data.text || snapshot.pending.write) return;
      arm('refreshed');
      call('read');
      return { data: { text: marked(data.text, textRead(data.text.disk), report) } };
    },
    READ: (_event, { call }) => {
      call('read');
    },
    // One that could not be read may be readable by now, whatever it was that changed
    CHANGED: ({ changed }, { data, call }) => {
      if (data.failure !== undefined || isOf(changed, data.path)) call('read');
    },
    APPLY_HUNK: ({ hunk }, { call }) => {
      call('hunk', hunk);
    },
    RESOLVE: ({ strategy }, { call }) => {
      call('resolve', strategy);
    },
  },
});

/** Which file of a pull request, and the folder whose repository it is read from */
export type PullRequestFile = PRFileDiffWhere & { folder: string };

type PullRequestDiffShape = {
  data: {
    of: PullRequestFile;
    /** Nothing until it was read */
    diff: GitDiff | undefined;
    /** Why it could not be read as it is now */
    failure: string | undefined;
    /** It needs a version of the file that the clone was not given, and that can be downloaded */
    isMissing: boolean;
  };
  calls: { read: { readonly single: { fetchMissing?: boolean } } };
};

export type PullRequestDiffEvent =
  /** It is opened again, or tried again once it could not be read */
  { type: 'READ' } | { type: 'FETCH_MISSING' };

export const pullRequestDiffState = state<PullRequestDiffShape, PullRequestDiffEvent>()({
  data: { of: given, diff: undefined, failure: undefined, isMissing: false },
  run: ({ call }) => {
    call('read', {});
  },
  calls: ({ single }) => ({
    read: single('pullRequests', 'readFileDiff', {
      whenPending: 'restart',
      args: (how, { of: { folder, ...where } }) => ({ directory: folder, ...where, ...how }),
      done: (outcome) => {
        if (outcome.ok) return { data: { diff: outcome.value, failure: undefined, isMissing: false } };
        const { kind, message } = outcome.failure;
        return { data: { failure: message, isMissing: kind === 'content-missing' } };
      },
    }),
  }),
  on: {
    READ: (_event, { call }) => {
      call('read', {});
    },
    FETCH_MISSING: (_event, { call }) => {
      call('read', { fetchMissing: true });
    },
  },
});
