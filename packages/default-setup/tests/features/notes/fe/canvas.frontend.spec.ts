// What is typed in a note is saved, though the pause it waits for never comes: another surface is opened, or another
// note is typed in.
import type { TiptapEditorHTMLElement } from '@tiptap/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { system, type EventsOf } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import type { NoteSummary } from '#generated/types.ts';
import NotesCanvas from '#features/notes/fe/canvas.vue';
import notesState from '#features/notes/fe/state.ts';
import { input, mount, unmountAll } from '../../../_support/page.ts';

const note = (id: string, over: Partial<NoteSummary> = {}): NoteSummary => ({
  id,
  parentId: null,
  title: id,
  icon: null,
  noteType: 'document',
  completed: false,
  hideCompletedChildren: false,
  displayOrder: 0,
  savedDisplayOrder: null,
  childCount: 0,
  createdAt: 1,
  favorite: false,
  ...over,
});
const NOTES = [
  note('Note-a'),
  note('Note-b'),
  note('Note-list', { noteType: 'tasklist' }),
  ...['Note-task', 'Note-next-task'].map((id) => note(id, { noteType: 'task', parentId: 'Note-list' })),
];

let sys: ReturnType<typeof system>;
let settings: ReturnType<typeof bindSettings>;
let send: (event: EventsOf<typeof notesState>) => void;
/** What the backend was asked to write */
let written: unknown[];

beforeEach(async () => {
  // jsdom has no CSS.escape. The ids here need no escaping
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  startFeTestRuntime({ client: { watchView: () => () => {} } });
  settings = bindSettings(fakeSettings());
  settings.activate();
  written = [];
  sys = system({ side: 'window' });
  sys.attach({
    tell: () => {},
    ask: (_to, name, args) => {
      if (name === 'UPDATE_NOTE') written.push(args);
      return () => {};
    },
    follow: (_feature, view, args, updated) => {
      const { id } = (args ?? {}) as { id?: string };
      const value =
        view === 'tree'
          ? NOTES
          : view === 'note'
            ? { ...NOTES.find((each) => each.id === id), content: 'Stored', updatedAt: 1, lastSeen: 0 }
            : [];
      queueMicrotask(() => updated({ ok: true, value }));
      return { stop: () => {} };
    },
  });
  const notes = sys.start('default-setup/notes', notesState);
  send = (event) => {
    sys.send(notes, event);
  };
  await nextTick();
});
afterEach(() => {
  vi.useRealTimers();
  unmountAll();
  sys.stop();
  settings.dispose();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const editor = () => document.querySelector<TiptapEditorHTMLElement>('.ProseMirror')!.editor!;
async function show() {
  await mount(NotesCanvas, {}, (app) => provide(app, sys));
  await vi.waitFor(() => expect(editor()).toBeDefined());
}

/** Opens a note, or a task in its list, and shows it */
async function open(id: string) {
  send({ type: 'NOTE.SELECT', noteId: id });
  await nextTick();
  await show();
  expect([input('Title').value, editor().getText()]).toEqual([id, 'Stored']);
}

const TYPING = {
  title: async () => {
    const title = input('Title');
    title.value = 'Typed last';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
  },
  content: async () => {
    editor().commands.setContent('Typed last', { emitUpdate: true });
    await nextTick();
  },
};
const CASES = (['title', 'content'] as const).flatMap(
  (field) =>
    [
      [field, 'Note-a', 'Note-b'],
      [field, 'Note-task', 'Note-next-task'],
    ] as const,
);

it.each(CASES)('saves the %s typed last in %s, once, when another surface is opened at once', async (field, id) => {
  await open(id);
  vi.useFakeTimers();
  await TYPING[field]();
  expect(written).toEqual([]);

  unmountAll();
  await vi.advanceTimersByTimeAsync(1000);
  expect(written).toEqual([{ id, [field]: 'Typed last' }]);
});

it.each(CASES)('saves the %s typed last in %s, once, when %s is opened and typed in at once', async (field, id, next) => {
  await open(id);
  vi.useFakeTimers();
  await TYPING[field]();
  send({ type: 'NOTE.SELECT', noteId: next });
  // Draws the next note and its editor, and leaves the clock where it is
  await vi.advanceTimersByTimeAsync(0);
  await TYPING[field]();

  await vi.advanceTimersByTimeAsync(1000);
  expect(written).toEqual([
    { id, [field]: 'Typed last' },
    { id: next, [field]: 'Typed last' },
  ]);
});

it('shows what was typed last when the note is come back to', async () => {
  await open('Note-a');
  await TYPING.title();
  await TYPING.content();
  unmountAll();
  await show();
  expect([input('Title').value, editor().getText()]).toEqual(['Typed last', 'Typed last']);
});

it('saves nothing when nothing was typed', async () => {
  await open('Note-a');
  vi.useFakeTimers();
  unmountAll();
  await vi.advanceTimersByTimeAsync(1000);
  expect(written).toEqual([]);
});
