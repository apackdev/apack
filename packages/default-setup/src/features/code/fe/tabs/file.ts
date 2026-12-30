// A file open in a tab of this window: what it is, and its text against what is on disk, which is read again whenever
// something else writes it, for as long as the tab is open.
import { given } from '@apackdev/state';
import { state } from '#generated/fe.ts';
import type { FileContent } from '../../be/types.ts';
import { afterRead, afterSave, isUnsaved, marked, textRead, type EditedText, type TextEvent, type TextReport } from './edited-text.ts';
import { keepText } from './kept-texts.ts';

/** A place in a file. `text` is what the line there holds, by which a text without lines finds it */
export interface Place {
  line: number;
  column: number;
  text?: string;
}

interface FileData {
  /** Its tab's */
  id: string;
  path: string;
  /** What it was last read as, nothing until it was */
  kind: FileContent['kind'] | undefined;
  size: number;
  /** Its text, where it is one to edit, or was when something was typed into it, which may be from before it was read */
  text: EditedText | undefined;
  /** What is drawn of it where it is no text to edit: of an image a URL that holds it, of another encoding what can be read of it */
  content: string;
  /** The newest version of the file that is known: another one is what is waited for */
  version: string | undefined;
  /** Why it could not be read as it is now */
  failure: string | undefined;
  /** Where in it to go, until it is shown there */
  goTo: Place | undefined;
}

export type FileReport =
  | TextReport
  /** There is no such file, and there was none when the tab opened */
  | { type: 'NOT_THERE' };

type FileShape = {
  data: FileData;
  reports: FileReport;
  arms: { refreshed: 'single' };
  calls: {
    read: 'single';
    change: 'single';
    write: { readonly many: string };
  };
};

export type FileEvent =
  | TextEvent
  /** It is opened again, or tried again once it could not be read */
  | { type: 'READ' }
  | { type: 'MOVED'; path: string }
  /** The window is connected again */
  | { type: 'CONNECTED' }
  | { type: 'GO_TO'; place: Place }
  | { type: 'WENT' };

export const fileState = state<FileShape, FileEvent>()({
  data: {
    id: given,
    path: given,
    kind: undefined,
    size: 0,
    text: given,
    content: '',
    version: undefined,
    failure: undefined,
    goTo: undefined,
  },
  run: ({ call }) => {
    call('read');
  },
  loads: (load) => ({
    textKept: load({
      from: ['id', 'path', 'text'],
      args: ({ id, path, text }) => ({ id, path, text }),
      work: ({ id, path, text }) => keepText({ kind: 'file', id, path }, text),
      done: () => {},
    }),
  }),
  arms: ({ single }) => ({
    /** For as long as it is said that the text shown was replaced by the disk's */
    refreshed: single({ after: 3000, expired: () => {} }),
  }),
  calls: ({ single, many }) => ({
    read: single('code', 'readFile', {
      whenPending: 'restart',
      args: ({ path }) => ({ path }),
      done: (outcome, { data, snapshot, report, call, arm }) => {
        // It may be from before what is being saved, or from after it, and is read again once that has ended
        if (snapshot.pending.write) return;
        if (!outcome.ok) {
          const { failure } = outcome;
          // It may be readable again once it has been written
          if (data.version !== undefined) call('change');
          else if (failure.kind === 'file' && failure.code === 'NOT_FOUND') report({ type: 'NOT_THERE' });
          return { data: { failure: failure.message } };
        }
        const { kind, size, version, content } = outcome.value;
        const isText = kind === 'text';
        const text = marked(data.text, afterRead(data.text, isText ? content : undefined), report);
        if (data.text && !isUnsaved(data.text) && data.text.text !== text?.text) arm('refreshed');
        call('change');
        return { data: { kind, size, version, text, content: isText ? '' : content, failure: undefined } };
      },
    }),
    change: single('code', 'waitForChange', {
      whenPending: 'restart',
      args: ({ path, version }) => ({ path, version: version! }),
      done: (outcome, { call }) => {
        // It ends without another version when the connection does, and is made again with the next (`CONNECTED`)
        if (!outcome.ok) return;
        call('read');
        return { data: { version: outcome.value } };
      },
    }),
    /** One after the other, so the disk ends with what was saved last */
    write: many('code', 'writeFile', {
      concurrency: 1,
      args: (content, { path }) => ({ path, content }),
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
    // Of anything but text there is only what is drawn of it here, which is not to be written over the file
    SAVE: (_event, { data, call }) => {
      if (data.text) call('write', data.text.text);
    },
    TAKE_FROM_DISK: (_event, { data, snapshot, report, call, arm }) => {
      // What is being saved is what the disk has in a moment
      if (!data.text || snapshot.pending.write) return;
      arm('refreshed');
      call('read');
      return { data: { text: marked(data.text, textRead(data.text.disk), report) } };
    },
    READ: (_event, { call }) => {
      call('read');
    },
    MOVED: ({ path }, { call }) => {
      call('read');
      return { data: { path } };
    },
    // Where it is neither read nor waited for, that ended with the connection before
    CONNECTED: (_event, { snapshot, call }) => {
      if (!snapshot.pending.read && !snapshot.pending.change) call('read');
    },
    GO_TO: ({ place }) => ({ data: { goTo: place } }),
    WENT: () => ({ data: { goTo: undefined } }),
  },
});
