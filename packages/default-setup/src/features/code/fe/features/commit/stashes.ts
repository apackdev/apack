// The stashes there are, and the files of those that were opened.
import { given, type Read } from '@apackdev/state';
import type { ChangedFile, StashEntry } from '@apackdev/git';
import { ask } from '#generated/events.ts';
import { state } from '#generated/fe.ts';
import { folderOf, inFolder } from '../../utils/in-folder.ts';
import { endOf, taking } from '../../utils/taking.ts';
import { letGoOfMessage } from './composer.ts';
import { failed, type PartReport } from './reports.ts';

type StashesShape = {
  data: {
    directory: string;
    list: StashEntry[];
    /** The files of each stash that is open, by its index */
    files: Record<string, ChangedFile[]>;
  };
  reports: PartReport;
  loads: { list: 'single' };
  calls: {
    readFiles: 'each';
    stash: { readonly single: Stash };
    apply: { readonly many: { index: number } };
    pop: { readonly many: { index: number } };
    drop: { readonly many: { index: number } };
    clear: 'many';
  };
};

type Stash = {
  message?: string;
  stagedOnly?: boolean;
  paths?: string[];
  /** Its message is the one being written for a commit, which it takes */
  takesMessage?: boolean;
};

export type StashesEvent =
  | { type: 'READ' }
  | { type: 'TOGGLE_FILES'; index: number }
  | ({ type: 'STASH' } & Stash)
  | { type: 'APPLY'; index: number }
  | { type: 'POP'; index: number }
  | { type: 'DROP'; index: number }
  | { type: 'CLEAR' };

const areSame = (one: readonly Read<StashEntry>[], other: readonly Read<StashEntry>[]) =>
  one.length === other.length
  && one.every((stash, i) => stash.ref === other[i]!.ref && stash.date === other[i]!.date && stash.message === other[i]!.message);

export const stashesState = state<StashesShape, StashesEvent>()({
  data: { directory: given, list: [], files: {} },
  loads: (load) => ({
    list: load('sourceControl', 'readStashes', {
      from: ['directory'],
      args: folderOf,
      done: (outcome, { data, cancel, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        if (areSame(data.list, outcome.value)) return;
        // Files are held by a stash's index, which is another stash's in another list
        cancel('readFiles');
        return { data: { list: outcome.value, files: {} } };
      },
    }),
  }),
  calls: ({ single, each, many }) => ({
    readFiles: each('sourceControl', 'readStashChanges', {
      whenPending: 'restart',
      args: (key, { directory }) => ({ directory, index: Number(key) }),
      done: (outcome, { key, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        return {
          data: (d) => {
            d.files[key] = outcome.value;
          },
        };
      },
    }),
    stash: single({
      whenPending: 'restart',
      args: ({ message, stagedOnly, paths, takesMessage }, { directory }) => ({
        asked: { directory, message, stagedOnly, paths: paths && [...paths] },
        takesMessage,
      }),
      work: ({ asked, takesMessage }) =>
        taking(ask('sourceControl', 'stash', asked), () => {
          if (takesMessage) letGoOfMessage(asked.directory, asked.message ?? '');
        }),
      done: (work, { report }) => {
        const outcome = endOf(work);
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
      },
    }),
    apply: many('sourceControl', 'applyStash', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
        reload('list');
      },
    }),
    pop: many('sourceControl', 'popStash', {
      args: inFolder,
      done: (outcome, { report, reload }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
        reload('list');
      },
    }),
    drop: many('sourceControl', 'dropStash', {
      args: inFolder,
      done: (outcome, { report }) => {
        if (outcome.ok) report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        else failed(outcome, { report });
      },
    }),
    clear: many('sourceControl', 'clearStashes', {
      args: folderOf,
      done: (outcome, { report }) => {
        if (outcome.ok) report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        else failed(outcome, { report });
      },
    }),
  }),
  on: {
    READ: (_event, { reload }) => {
      reload('list');
    },
    TOGGLE_FILES: ({ index }, { data, cancel, call }) => {
      const key = String(index);
      if (!(key in data.files)) {
        call('readFiles', key);
        return;
      }
      cancel('readFiles', key);
      return {
        data: (d) => {
          delete d.files[key];
        },
      };
    },
    STASH: ({ type: _type, ...stash }, { call }) => {
      call('stash', stash);
    },
    APPLY: ({ index }, { call }) => {
      call('apply', { index });
    },
    POP: ({ index }, { call }) => {
      call('pop', { index });
    },
    DROP: ({ index }, { call }) => {
      call('drop', { index });
    },
    CLEAR: (_event, { call }) => {
      call('clear');
    },
  },
});
