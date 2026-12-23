// A row of the prompts list opens its prompt wherever it is clicked; from the keyboard its name does.
import { afterEach, expect, it, vi } from 'vitest';
import PromptsList from '#features/prompts/fe/components/PromptsList.vue';
import { button, mount, press, unmountAll } from '../../../_support/page.ts';

afterEach(unmountAll);

it('opens the prompt whose name is pressed, once', async () => {
  const open = vi.fn();
  await mount(PromptsList, {
    prompts: [
      { id: 'prompt-a', label: 'First' },
      { id: 'prompt-b', label: 'Second' },
    ],
    categories: [],
    selectedCategories: [],
    hasPrompts: true,
    hasMore: false,
    loadingMore: false,
    onSelect: open,
  });

  button('Second').focus();
  await press('Enter');
  expect(open.mock.calls).toEqual([['prompt-b']]);

  button('First').closest('tr')!.click();
  expect(open.mock.calls).toEqual([['prompt-b'], ['prompt-a']]);
});
