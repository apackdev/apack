// The code of an action or a prompt, open in a tab of this window.
import { given } from '@apackdev/state';
import { state } from '#generated/state.ts';
import type { CodeScript } from '../../be/types.ts';
import { afterRead, afterSave, marked, textRead, type EditedText, type TextEvent, type TextReport } from './edited-text.ts';

export type ScriptReport =
  | TextReport
  | { type: 'NAMED'; name: string }
  /** There is no such action or prompt */
  | { type: 'NOT_THERE' };

type ScriptShape = {
  data: {
    of: 'action' | 'prompt';
    id: string;
    /** Nothing until it was read */
    text: EditedText | undefined;
    /** What the code is given, by name */
    params: CodeScript['params'];
    /** Why it could not be read as it is now */
    failure: string | undefined;
  };
  reports: ScriptReport;
  calls: {
    read: 'single';
    write: { readonly many: string };
  };
};

export type ScriptEvent =
  | TextEvent
  /** It is opened again, or tried again once it could not be read */
  | { type: 'READ' };

export const scriptState = state<ScriptShape, ScriptEvent>()({
  data: { of: given, id: given, text: undefined, params: {}, failure: undefined },
  run: ({ call }) => call('read'),
  calls: ({ single, many }) => ({
    read: single('code', 'readScript', {
      whenPending: 'restart',
      args: ({ of, id }) => ({ of, id }),
      done: (outcome, { data, snapshot, report }) => {
        // It may be from before what is being saved, or from after it, and is read again once that has ended
        if (snapshot.pending.write) return;
        if (!outcome.ok) {
          if (outcome.failure.kind === 'not-found') report({ type: 'NOT_THERE' });
          return { data: { failure: outcome.failure.message } };
        }
        const { name, code, params } = outcome.value;
        report({ type: 'NAMED', name });
        return { data: { text: marked(data.text, afterRead(data.text, code), report), params, failure: undefined } };
      },
    }),
    /** One after the other, so what was saved last is what is kept */
    write: many('code', 'saveScript', {
      concurrency: 1,
      args: (code, { of, id }) => ({ of, id, code }),
      done: (outcome, { input: code, data, report, call }) => {
        call('read');
        return { data: { text: afterSave(data.text!, code, outcome.ok ? undefined : outcome.failure.message, report) } };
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
    TAKE_FROM_DISK: (_event, { data, snapshot, report }) => {
      // What is being saved is what is kept in a moment
      if (data.text && !snapshot.pending.write) return { data: { text: marked(data.text, textRead(data.text.disk), report) } };
    },
    READ: (_event, { call }) => call('read'),
  },
});
