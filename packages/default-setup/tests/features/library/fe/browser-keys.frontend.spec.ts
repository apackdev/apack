// The library's file browser from the keyboard: the focus and the selection move together, and a key does what the
// focused control says it does.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import { startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import FileSystemBrowser from '#features/library/fe/components/FileSystemBrowser.vue';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

const document_ = (name: string) => ({
  id: `Document-${name}`, type: 'document', name, content: '', updatedAt: '2026-01-01', size: '1 KB', kind: 'Document',
});
const create = vi.fn();
const open = vi.fn();
const props = reactive({
  items: [] as ReturnType<typeof document_>[], currentPath: [], selectedItems: [] as string[], sortBy: 'name', sortDirection: 'asc',
  currentFolderId: null, breadcrumbs: [], expandedFolderIds: [], expandedFolderChildren: {}, loadingFolderIds: [], isInSymlinkContext: false,
  onSELECT_ITEMS: ({ itemIds }: { itemIds: string[] }) => { props.selectedItems = itemIds; },
  onCREATE_DOCUMENT: create,
  onDOUBLE_CLICK_ITEM: open,
});

beforeEach(async () => {
  startFeTestRuntime();
  props.items = ['Alpha', 'Beta', 'Gamma'].map(document_);
  props.selectedItems = [];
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
