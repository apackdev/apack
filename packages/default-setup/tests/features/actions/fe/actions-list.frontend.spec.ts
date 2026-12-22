// A row of the actions list opens its action wherever it is clicked; from the keyboard its name does.
import { afterEach, expect, it, vi } from 'vitest';
import ActionsList from '#features/actions/fe/components/ActionsList.vue';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

afterEach(unmountAll);

it('opens the action whose name is pressed, once', async () => {
  const open = vi.fn();
  await mount(ActionsList, {
    actions: [
      { id: 'action-a', label: 'First' },
      { id: 'action-b', label: 'Second' },
    ],
    categories: [],
    selectedCategories: [],
    hasActions: true,
    hasMore: false,
    loadingMore: false,
    onSelect: open,
  });

  button('Second').focus();
  await press('Enter');
  expect(open.mock.calls).toEqual([['action-b']]);

  button('First').closest('tr')!.click();
  expect(open.mock.calls).toEqual([['action-b'], ['action-a']]);
});
