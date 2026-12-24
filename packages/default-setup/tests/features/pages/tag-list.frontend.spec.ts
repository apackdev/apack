// The tags with their colours, as Pages and its page of the settings show them
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import TagList from '#features/pages/fe/TagList.vue';

const doors = vi.hoisted(() => ({ feature: {} as Record<string, unknown> }));
vi.mock('#generated/fe.ts', () => ({ useFeature: () => doors.feature }));

let prompts: ReturnType<typeof fakePrompts>;
let stop: () => void;
beforeEach(() => {
  prompts = fakePrompts();
  stop = startFeTestRuntime({ prompts });
});
afterEach(() => {
  unmountAll();
  stop();
});

it('shows no tag to remove before it knows which pages have it, and then asks first where any has', async () => {
  const inUse = reactive({
    data: undefined as Array<{ name: string; count: number }> | undefined,
    error: 'The database is closed' as string | undefined,
    refresh: vi.fn(),
  });
  const removeTag = vi.fn(async () => ({ ok: true, value: undefined }));
  doors.feature = {
    view: { tags: () => inUse },
    settings: { tags: [{ name: 'bug', color: '#ef4444' }, { name: 'later' }] },
    run: { removeTag },
  };
  const root = await mount(TagList);

  expect(root.querySelector('[role="alert"]')?.textContent).toContain('The database is closed');
  expect(root.querySelector('[aria-label^="Remove bug"]')).toBeNull();

  Object.assign(inUse, { data: [{ name: 'bug', count: 2 }], error: undefined });
  await settle();
  byRole('button', 'Remove bug…').click();
  await settle();
  expect(prompts.confirmations).toMatchObject([{ title: 'Remove “bug” from 2 pages?', danger: true }]);
  expect(removeTag).not.toHaveBeenCalled();

  byRole('button', 'Remove later').click();
  await settle();
  expect(prompts.confirmations, 'no page has it').toHaveLength(1);
  expect(removeTag).toHaveBeenCalledExactlyOnceWith({ name: 'later' });
});
