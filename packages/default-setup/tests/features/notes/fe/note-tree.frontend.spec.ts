import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { NoteSummary } from '../../../../src/features/notes/be/types.ts';
import NoteTreeItem from '#features/notes/fe/components/NoteTreeItem.vue';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

beforeEach(() => {
  startFeTestRuntime();
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
});

const note = (id: string, title: string, over: Partial<NoteSummary> = {}) =>
  ({
    id: `Note-${id}`,
    title,
    icon: null,
    noteType: 'document',
    parentId: null,
    displayOrder: 0,
    completed: false,
    favorite: false,
    hideCompletedChildren: false,
    ...over,
  }) as NoteSummary;

async function draw(notes: NoteSummary[], on: Record<string, unknown>, taskMode = false) {
  await mount(NoteTreeItem, {
    note: notes[0],
    allNotes: notes,
    currentNoteId: null,
    expandedNodeIds: [],
    depth: 0,
    getItemClass: () => '',
    taskMode,
    ...on,
  });
}

it('a note is selected, added to the selection and opened from its title', async () => {
  const [select, toggle, open] = [vi.fn(), vi.fn(), vi.fn()];
  await draw([note('1', 'Plan')], { onSelect: select, onToggleSelect: toggle, onOpen: open });
  button('Plan').focus();

  await press('Enter');
  expect(select.mock.calls).toEqual([['Note-1']]);

  button('Plan').dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
  expect(toggle.mock.calls).toEqual([['Note-1']]);

  await press('ArrowDown', { metaKey: true });
  expect(open.mock.calls).toEqual([['Note-1']]);
  expect(select).toHaveBeenCalledOnce();
});

it('its other buttons do their own work and leave the selection alone', async () => {
  const [select, expand, complete] = [vi.fn(), vi.fn(), vi.fn()];
  await draw(
    [note('1', 'Ship', { noteType: 'task' }), note('2', 'Test', { noteType: 'task', parentId: 'Note-1' as never })],
    { onSelect: select, onToggleExpand: expand, onToggleComplete: complete },
    true,
  );

  button('Notes in Ship').focus();
  await press('Enter');
  expect(expand.mock.calls).toEqual([['Note-1']]);

  button('Completed: Ship').focus();
  await press(' ');
  expect(complete.mock.calls).toEqual([['Note-1']]);
  expect(select).not.toHaveBeenCalled();
});
