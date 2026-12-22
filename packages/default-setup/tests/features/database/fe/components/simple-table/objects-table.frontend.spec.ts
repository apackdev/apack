import { afterEach, expect, it, vi } from 'vitest';
import ObjectsTable from '#features/database/fe/components/simple-table/components/ObjectsTable.vue';
import { focused, mount, press, pressMenuKey, unmountAll } from '../../../../../_support/page.ts';

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

it('the menu key opens the menu of the row with the focus, whose items the keys walk and press', async () => {
  const written = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, platform: navigator.platform, clipboard: { writeText: written } });
  await mount(ObjectsTable, {
    headers: ['id', 'name'],
    rows: [
      { id: 'Note-1', name: 'First' },
      { id: 'Note-2', name: 'Second' },
    ],
  });
  const row = document.querySelectorAll<HTMLElement>('tbody tr')[1];
  row.focus();

  await pressMenuKey();
  await vi.waitFor(() => expect(focused()).toBe('Copy as JSON'));
  await press('ArrowDown');
  await press('Enter');
  expect(written).toHaveBeenCalledExactlyOnceWith('Note-2');
  await vi.waitFor(() => expect(focused()).toBe(row.textContent?.trim()));
});
