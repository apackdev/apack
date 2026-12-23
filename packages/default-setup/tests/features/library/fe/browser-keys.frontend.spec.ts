// The library's file browser from the keyboard: the focus and the selection move together, and a key does what the
// focused control says it does.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import FileSystemBrowser from '#features/library/fe/components/FileSystemBrowser.vue';
import { announced, button, focused, mount, press, pressMenuKey, unmountAll } from '../../../_support/page.ts';

const document_ = (name: string) => ({
  id: `Document-${name}`,
  type: 'document',
  name,
  content: '',
  updatedAt: '2026-01-01',
  size: '1 KB',
  kind: 'Document',
});
const folder = (name: string, isSymlink = false) => ({
  id: `Collection-${name}`,
  type: 'folder',
  name,
  childCount: 1,
  isSymlink,
  updatedAt: '2026-01-01',
  size: '1 item',
  kind: 'Folder',
});
const create = vi.fn();
const move = vi.fn();
const open = vi.fn();
const props = reactive({
  items: [] as (ReturnType<typeof document_> | ReturnType<typeof folder>)[],
  currentPath: [],
  selectedItems: [] as string[],
  sortBy: 'name',
  sortDirection: 'asc',
  currentFolderId: null,
  breadcrumbs: [],
  expandedFolderIds: [] as string[],
  expandedFolderChildren: {} as Record<string, (ReturnType<typeof document_> | ReturnType<typeof folder>)[]>,
  loadingFolderIds: [],
  isInSymlinkContext: false,
  onSELECT_ITEMS: ({ itemIds }: { itemIds: string[] }) => {
    props.selectedItems = itemIds;
  },
  onCREATE_DOCUMENT: create,
  onDOUBLE_CLICK_ITEM: open,
  onMOVE_ITEMS: move,
});

beforeEach(async () => {
  startFeTestRuntime();
  props.items = ['Alpha', 'Beta', 'Gamma'].map(document_);
  props.selectedItems = [];
  props.expandedFolderIds = [];
  await mount(FileSystemBrowser, props);
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.clearAllMocks();
});

it('the arrows take the focus from item to item with the selection', async () => {
  button('Alpha').focus();
  await press('Enter');
  expect(props.selectedItems).toEqual(['Document-Alpha']);

  await press('ArrowDown');

  expect(props.selectedItems).toEqual(['Document-Beta']);
  expect(document.activeElement).toBe(button('Beta'));
});

it('the selected item opens with the shortcut that stands for a double click', async () => {
  button('Beta').focus();
  await press('Enter');

  await press('ArrowDown', { metaKey: true });

  expect(open).toHaveBeenCalledExactlyOnceWith({ item: props.items[1] });
  expect(props.selectedItems).toEqual(['Document-Beta']);
});

it('Enter presses the button it is on while an item is selected, and renames that item from its own name', async () => {
  button('Alpha').click();
  await nextTick();

  button('New Document').focus();
  await press('Enter');
  expect(create).toHaveBeenCalledOnce();
  expect(document.querySelector('input')).toBeNull();

  button('Alpha').focus();
  await press('Enter');
  expect(document.querySelector('input')?.value).toBe('Alpha');
});

it('goes on hearing the keys when the item with the focus is gone', async () => {
  button('Beta').focus();
  props.items = props.items.filter((item) => item.name !== 'Beta');
  await nextTick();
  await nextTick();

  await press('ArrowDown');

  expect(props.selectedItems).toEqual(['Document-Alpha']);
});

/** The items of the menu of the row with the focus */
const menuOf = async () => {
  await pressMenuKey();
  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
};

it('selects several with Shift and an arrow, and one more or less with Cmd and Enter', async () => {
  button('Alpha').focus();
  await press('Enter');
  await press('ArrowDown', { shiftKey: true });
  await press('ArrowDown', { shiftKey: true });
  expect([props.selectedItems, focused(), announced()]).toEqual([
    ['Document-Alpha', 'Document-Beta', 'Document-Gamma'],
    'Gamma',
    '3 selected',
  ]);
  await press('ArrowUp', { shiftKey: true });
  expect(props.selectedItems).toEqual(['Document-Alpha', 'Document-Beta']);

  button('Alpha').focus();
  await press('Enter', { metaKey: true });
  expect(props.selectedItems).toEqual(['Document-Beta']);
  await press('Enter', { metaKey: true });
  expect(props.selectedItems).toEqual(['Document-Beta', 'Document-Alpha']);

  props.selectedItems = ['Document-Alpha'];
  await nextTick();
  await press('Enter', { metaKey: true });
  expect(props.selectedItems).toEqual([]);
  expect(document.querySelector('input'), 'taking the only one out does not rename it').toBeNull();
});

it('starts a range at what is selected, not at the item last taken out', async () => {
  props.selectedItems = ['Document-Gamma', 'Document-Alpha'];
  await nextTick();
  button('Alpha').focus();
  await press('Enter', { metaKey: true });
  await press('ArrowDown', { shiftKey: true });
  expect([...props.selectedItems].sort()).toEqual(['Document-Beta', 'Document-Gamma']);
});

it('moves the items selected into a folder from its menu, and out of one from theirs', async () => {
  props.items = [folder('Notes'), ...props.items];
  props.expandedFolderIds = ['Collection-Notes'];
  props.expandedFolderChildren = { 'Collection-Notes': [document_('Inside')] };
  props.selectedItems = ['Document-Alpha', 'Document-Beta'];
  await nextTick();
  button('Notes').focus();
  (await menuOf()).find((item) => item.textContent?.trim() === 'Move 2 Selected to Notes')!.focus();
  await press('Enter');
  expect(move).toHaveBeenCalledExactlyOnceWith({ itemIds: ['Document-Alpha', 'Document-Beta'], targetFolderId: 'Collection-Notes' });

  await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
  props.selectedItems = ['Document-Inside'];
  await nextTick();
  button('Inside').focus();
  (await menuOf()).find((item) => item.textContent?.trim() === 'Move 1 Selected to Home')!.focus();
  await press('Enter');
  expect(move).toHaveBeenLastCalledWith({ itemIds: ['Document-Inside'], targetFolderId: null });
});

it('offers a stored document no folder on disk to move into, however deep the list shows one', async () => {
  props.items = [folder('Notes'), ...props.items];
  props.expandedFolderIds = ['Collection-Notes'];
  props.expandedFolderChildren = { 'Collection-Notes': [folder('Disk', true), folder('Plain')] };
  props.selectedItems = ['Document-Alpha'];
  await nextTick();

  const moves = async (name: string) => {
    button(name).focus();
    const labels = (await menuOf()).map((item) => item.textContent?.trim());
    await press('Escape');
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).toBeNull());
    return labels.filter((label) => label?.startsWith('Move '));
  };
  expect(await moves('Plain')).toEqual(['Move 1 Selected to Plain']);
  expect(await moves('Disk')).toEqual([]);
});
