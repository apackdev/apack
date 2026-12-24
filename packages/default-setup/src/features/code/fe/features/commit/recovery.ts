// What was thrown away here and can come back: a discard, asked about before it is done and offered back after, and the
// last write Undo takes back.
import { given } from '@apackdev/state';
import { state } from '#generated/state.ts';
import type { UndoableAfter } from '#features/sourceControl/be/types.ts';
import { inFolder } from '../../utils/in-folder.ts';
import { confirmDiscard, confirmPublished } from './confirmations.ts';
import { failed, type PartReport } from './reports.ts';

type RecoveryShape = {
  data: {
    directory: string;
    /** The last discard that kept something, until it is put back or dismissed */
    lastDiscard: { id: string; paths: string[]; notKept: string[] } | null;
    /** What putting a discard back left alone, having changed since */
    discardLeft: string[];
    lastUndoable: { id: string; summary: string } | null;
  };
  reports: PartReport;
  calls: {
    previewDiscard: { readonly single: { paths: string[] } };
    confirmDiscard: { readonly single: { paths: string[]; notKept: string[] } };
    discard: { readonly many: { paths: string[] } };
    restoreDiscarded: { readonly many: { id: string } };
    undoLast: { readonly single: { evenIfPublished?: boolean } };
    confirmUndo: { readonly single: { why: string } };
  };
};

export type RecoveryEvent =
  | { type: 'DISCARD'; paths: string[] }
  | { type: 'UNDO_DISCARD' }
  | { type: 'DISMISS_DISCARD' }
  | { type: 'UNDO_LAST' }
  | { type: 'DISMISS_UNDO' }
  | { type: 'WRITTEN'; after: UndoableAfter };

export const recoveryState = state<RecoveryShape, RecoveryEvent>()({
  data: { directory: given, lastDiscard: null, discardLeft: [], lastUndoable: null },
  calls: ({ single, many }) => ({
    previewDiscard: single('sourceControl', 'previewDiscard', {
      whenPending: 'restart',
      args: inFolder,
      done: (outcome, { input: { paths }, report, call }) => {
        if (!outcome.ok) failed(outcome, { report });
        call('confirmDiscard', { paths: [...paths], notKept: outcome.ok ? outcome.value : [] });
      },
    }),
    confirmDiscard: single({
      work: ({ paths, notKept }) => confirmDiscard(paths, notKept),
      done: (outcome, { input: { paths }, call }) => {
        if (outcome.ok && outcome.value) call('discard', { paths: [...paths] });
      },
    }),
    discard: many('sourceControl', 'discard', {
      args: inFolder,
      done: (outcome, { input: { paths }, data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
        const { id, notKept } = outcome.value;
        return { data: { lastDiscard: id ? { id, paths: [...paths], notKept } : data.lastDiscard, discardLeft: [] } };
      },
    }),
    restoreDiscarded: many('sourceControl', 'restoreDiscarded', {
      args: inFolder,
      done: (outcome, { input: { id }, data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        report({ type: 'STATUS_MOVED' });
        return data.lastDiscard?.id === id ? { data: { lastDiscard: null, discardLeft: outcome.value.left } } : undefined;
      },
    }),
    undoLast: single('sourceControl', 'undoLast', {
      args: inFolder,
      done: (outcome, { data, report, call }) => {
        if (!outcome.ok) {
          if (outcome.failure.kind !== 'published') return failed(outcome, { report });
          call('confirmUndo', { why: outcome.failure.message });
          return;
        }
        const { undoable = data.lastUndoable } = outcome.value;
        return { data: { lastUndoable: undoable } };
      },
    }),
    confirmUndo: single({
      work: ({ why }) => confirmPublished(why, 'Undo here anyway'),
      done: (outcome, { call }) => {
        if (outcome.ok && outcome.value) call('undoLast', { evenIfPublished: true });
      },
    }),
  }),
  on: {
    DISCARD: ({ paths }, { snapshot, call }) => {
      if (!snapshot.pending.confirmDiscard) call('previewDiscard', { paths });
    },
    UNDO_DISCARD: (_event, { data: { lastDiscard }, call }) => {
      if (lastDiscard) call('restoreDiscarded', { id: lastDiscard.id });
    },
    DISMISS_DISCARD: () => ({ data: { lastDiscard: null, discardLeft: [] } }),
    UNDO_LAST: (_event, { call }) => {
      call('undoLast', {});
    },
    DISMISS_UNDO: () => ({ data: { lastUndoable: null } }),
    WRITTEN: ({ after: { undoable } }) => (undoable === undefined ? undefined : { data: { lastUndoable: undoable } }),
  },
});
