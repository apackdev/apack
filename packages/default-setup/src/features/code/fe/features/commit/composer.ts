// The message being written and the commits made with it: the trailers it ends with, one written for it, a commit and an
// amend of the last.
import { given, type Read } from '@apackdev/state';
import type { Trailer } from '@apackdev/git';
import { surfaceDrafts } from '@apackdev/sdk/fe';
import { state } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import { folderOf, inFolder } from '../../utils/in-folder.ts';
import { confirmPublished } from './confirmations.ts';
import { failed, type PartReport } from './reports.ts';

type Amend = { message?: string; evenIfPublished?: boolean };

type ComposerShape = {
  data: {
    directory: string;
    message: string;
    /** The paragraph the message ends with, which typing above it leaves as it is */
    ending: string | null;
    trailers: Trailer[];
  };
  reports: PartReport;
  calls: {
    commit: { readonly single: { message: string } };
    amend: { readonly single: Amend };
    confirmAmend: { readonly single: Amend & { why: string } };
    removeTrailer: { readonly many: { message: string; trailer: Trailer } };
    generate: 'single';
  };
};

export type ComposerEvent =
  | { type: 'TYPED'; message: string }
  | { type: 'COMMIT' }
  | { type: 'AMEND' }
  | { type: 'REMOVE_TRAILER'; trailer: Trailer }
  | { type: 'GENERATE' }
  /** A commit or a stash took this message */
  | { type: 'USED'; message: string };

/** The last of a message's paragraphs, where the trailers it ends with are. A message of one has none, that being its subject */
function endingOf(message: string): string | null {
  const paragraphs = message.split(/\r?\n\s*\r?\n/).filter((paragraph) => paragraph.trim());
  return paragraphs.length > 1 ? paragraphs.at(-1)! : null;
}

/** The messages being written, each in its folder */
const drafts = surfaceDrafts(ref('code'));
const draftIn = (directory: string) => `commit-message:${directory}`;

/** What is written in a folder starts as what was left there, before another folder was open or the app was closed */
export function leftIn({ directory }: Read<{ directory: string }>) {
  const left = drafts.get(draftIn(directory));
  const message = typeof left === 'string' ? left : '';
  return { directory, message, ending: endingOf(message) };
}

/** The message as it is now, whose trailers are read where it may end with some */
function written(message: string) {
  const ending = endingOf(message);
  return { data: ending === null ? { message, ending, trailers: [] } : { message, ending } };
}

/** The message without what was made with it, unless another was typed since. Git takes one without the space around it */
const without = (used: string, { message }: Read<ComposerShape['data']>) => (message.trim() === used.trim() ? written('') : undefined);

export const composerState = state<ComposerShape, ComposerEvent>()({
  data: { directory: given, message: given, ending: given, trailers: [] },
  loads: (load) => ({
    messageKept: load({
      from: ['directory', 'message'],
      args: ({ directory, message }) => ({ directory, message }),
      work: ({ directory, message }) => drafts.set(draftIn(directory), message || undefined),
      done: () => {},
    }),
    trailers: load('sourceControl', 'readTrailers', {
      from: ['directory', 'ending'],
      // Under any subject, so that typing in that asks git nothing again
      args: ({ directory, ending }) => (ending === null ? null : { directory, message: `Subject\n\n${ending}` }),
      done: (outcome, { report }) => (outcome.ok ? { data: { trailers: outcome.value } } : failed(outcome, { report })),
    }),
  }),
  calls: ({ single, many }) => ({
    commit: single('sourceControl', 'commit', {
      args: inFolder,
      done: (outcome, { input, data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        report({ type: 'STATUS_MOVED' });
        return without(input.message, data);
      },
    }),
    amend: single('sourceControl', 'amend', {
      args: inFolder,
      done: (outcome, { input, data, report, call }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind !== 'published') return failed(outcome, { report });
          call('confirmAmend', { ...input, why: outcome.failure.message });
          return;
        }
        report({ type: 'UNDOABLE_WRITTEN', after: outcome.value });
        report({ type: 'HISTORY_MOVED' });
        return without(input.message ?? '', data);
      },
    }),
    confirmAmend: single({
      work: ({ why }) => confirmPublished(why, 'Amend anyway'),
      done: (outcome, { input: { message }, call }) => {
        if (outcome.ok && outcome.value) call('amend', { message, evenIfPublished: true });
      },
    }),
    removeTrailer: many('sourceControl', 'removeTrailer', {
      args: inFolder,
      done: (outcome, { input, data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        return input.message === data.message ? written(outcome.value) : undefined;
      },
    }),
    generate: single('sourceControl', 'generateMessage', {
      args: folderOf,
      done: (outcome, { report }) => (outcome.ok ? written(outcome.value) : failed(outcome, { report })),
    }),
  }),
  on: {
    TYPED: ({ message }) => written(message),
    COMMIT: (_event, { data, snapshot: { pending }, call }) => {
      const message = data.message.trim();
      if (message && !pending.commit && !pending.amend) call('commit', { message });
    },
    AMEND: (_event, { data, snapshot: { pending }, call, report }) => {
      if (pending.commit || pending.amend) return;
      report({ type: 'GIT_FAILURE_OVER' });
      const message = data.message.trim();
      call('amend', message ? { message } : {});
    },
    REMOVE_TRAILER: ({ trailer }, { data, call }) => {
      call('removeTrailer', { message: data.message, trailer });
    },
    GENERATE: (_event, { call }) => {
      call('generate');
    },
    USED: ({ message }, { data }) => without(message, data),
  },
});
