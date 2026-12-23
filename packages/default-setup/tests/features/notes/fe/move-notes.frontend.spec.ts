// What dragging a note does, from the keyboard
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { bindSettings } from '#generated/settings-fe.ts';
import { provide } from '#generated/state-fe.ts';
import type { NoteSummary } from '#generated/types.ts';
import NotesPanel from '#features/notes/fe/panel.vue';
import notesState from '#features/notes/fe/state.ts';
import TaskListPanel from '#features/notes/fe/components/TaskListPanel.vue';
import { announced, button, focused, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  // jsdom has no CSS.escape. The ids here need no escaping
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  startFeTestRuntime();
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
});

const LIST = 'Note-list';
const task = (title: string, displayOrder: number, over: Partial<NoteSummary> = {}): NoteSummary =>
  ({
    id: `Note-${title}`,
    title,
    icon: null,
    noteType: 'task',
    parentId: LIST,
    displayOrder,
    completed: false,
    favorite: false,
    hideCompletedChildren: false,
    ...over,
  }) as NoteSummary;

/** A task list that reorders its tasks as the backend does, once it has answered */
async function taskList(...tasks: NoteSummary[]) {
  const list = task('list', 0, { noteType: 'tasklist', parentId: null });
  const props = reactive({
    tasks,
    allNotes: [list, ...tasks],
    selectedTaskId: null,
    expandedNodeIds: [] as string[],
    currentNoteId: LIST,
    currentNoteTitle: 'List',
    currentNoteIcon: null,
    showCompleted: true,
    onToggleExpand: (id: string) => {
      props.expandedNodeIds = [...props.expandedNodeIds, id];
    },
    onReorderTask: async (id: string, parentId: string | null, index: number) => {
      await nextTick();
      const beside = props.allNotes
        .filter((note) => note.parentId === parentId && note.id !== id)
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((note) => note.id);
      beside.splice(index, 0, id);
      props.allNotes = props.allNotes.map(
        (note) => (beside.includes(note.id) ? { ...note, parentId, displayOrder: beside.indexOf(note.id) } : note) as NoteSummary,
      );
      props.tasks = props.allNotes.filter((note) => note.parentId === LIST);
    },
  });
  await mount(TaskListPanel, props);
}

const titles = () => [...document.querySelectorAll('[data-note-title]')].map((title) => title.textContent);

it('moves the focused task past the ones beside it, keeps the focus on it and says where it is', async () => {
  await taskList(task('Plan', 0), task('Build', 1), task('Ship', 2));
  button('Ship').focus();

  await press('ArrowUp', { altKey: true });
  await vi.waitFor(() => expect(titles()).toEqual(['Plan', 'Ship', 'Build']));
  expect([focused(), announced()]).toEqual(['Ship', 'Ship, 2 of 3']);

  await press('ArrowDown', { altKey: true });
  await vi.waitFor(() => expect(titles()).toEqual(['Plan', 'Build', 'Ship']));
  // There is nowhere further down
  await press('ArrowDown', { altKey: true });
  expect([focused(), titles()]).toEqual(['Ship', ['Plan', 'Build', 'Ship']]);
});

it('moves a task into the one above it, which opens to show it, and out again', async () => {
  await taskList(task('Plan', 0), task('Build', 1), task('Ship', 2));
  button('Build').focus();

  await press('ArrowRight', { altKey: true });
  await vi.waitFor(() => expect(announced()).toBe('Build, 1 of 1 in Plan'));
  expect([focused(), titles()]).toEqual(['Build', ['Plan', 'Build', 'Ship']]);

  await press('ArrowLeft', { altKey: true });
  await vi.waitFor(() => expect(announced()).toBe('Build, 2 of 3'));
  expect(focused()).toBe('Build');
  // The list is as far out as a task goes
  await press('ArrowLeft', { altKey: true });
  expect(titles()).toEqual(['Plan', 'Build', 'Ship']);
});

it('goes past a completed task, and leaves one where it is', async () => {
  await taskList(task('Plan', 0), task('Done', 1, { completed: true }), task('Ship', 2));
  button('Ship').focus();
  await press('ArrowUp', { altKey: true });
  await vi.waitFor(() => expect(announced()).toBe('Ship, 1 of 2'));

  button('Done').focus();
  await press('ArrowUp', { altKey: true });
  expect(titles()).toEqual(['Ship', 'Plan', 'Done']);
});

it('opens the menu of the focused note, on its first item, and gives the focus back', async () => {
  await taskList(task('Plan', 0), task('Build', 1));
  button('Build').focus();
  await pressMenuKey();
  await vi.waitFor(() => expect(focused()).toBe('Add Document'));
  await press('Escape');
  expect(focused()).toBe('Build');
});

it('moves and selects notes in the tree of all of them', async () => {
  stopFeTestRuntime();
  startFeTestRuntime({ client: { watchView: () => () => {} } as never });
  const settings = bindSettings(fakeSettings());
  settings.activate();
  const asked: unknown[] = [];
  let pushTree = (_notes: NoteSummary[]) => {};
  const sys = system({ side: 'window' });
  sys.attach({
    tell: () => {},
    ask: (_to, name, args) => {
      asked.push([name, args]);
      return () => {};
    },
    follow: (_feature, view, _args, updated) => {
      if (view === 'tree') pushTree = (notes) => updated({ ok: true, value: notes });
      return { stop: () => {} };
    },
  });
  try {
    const notes = sys.start('default-setup/notes', notesState);
    pushTree(['One', 'Two', 'Three'].map((title, order) => task(title, order, { noteType: 'document', parentId: null })));
    await mount(NotesPanel, {}, (app) => provide(app, sys));
    button('One').focus();
    await press('Enter');
    button('Three').focus();
    await press('Enter', { shiftKey: true });
    expect(sys.read(notes).data.selectedNoteIds).toEqual(['Note-One', 'Note-Two', 'Note-Three']);
    await press('Enter', { metaKey: true });
    expect(sys.read(notes).data.selectedNoteIds).not.toContain('Note-Three');

    await press('ArrowUp', { altKey: true });
    expect(asked.at(-1)).toEqual(['REORDER_NOTE', { id: 'Note-Three', newParentId: null, newIndex: 1 }]);
  } finally {
    unmountAll();
    sys.stop();
    settings.dispose();
  }
});
