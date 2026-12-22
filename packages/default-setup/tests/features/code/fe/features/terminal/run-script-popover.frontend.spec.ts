import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import RunScriptPopover from '#features/code/fe/features/terminal/RunScriptPopover.vue';
import { announced, button, focused, mount, press, unmountAll } from '../../../../../_support/page.ts';

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

it('moves a script from its grip', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const props = reactive({
    scripts: ['Build', 'Test', 'Lint'].map((label) => ({ id: label, label, command: `npm run ${label}` })),
    onUpdate: (scripts: { id: string; label: string; command: string }[]) => {
      props.scripts = scripts;
    },
  });
  await mount(RunScriptPopover, props);
  button('Run Script').focus();
  await press('Enter');
  await vi.waitFor(() => button('Edit scripts'));
  button('Edit scripts').focus();
  await press('Enter');
  button('Move Lint').focus();

  await press('ArrowUp', { altKey: true });
  await nextTick();
  expect(props.scripts.map(({ label }) => label)).toEqual(['Build', 'Lint', 'Test']);
  expect([focused(), announced()]).toEqual(['Move Lint', 'Lint, 2 of 3']);
});
