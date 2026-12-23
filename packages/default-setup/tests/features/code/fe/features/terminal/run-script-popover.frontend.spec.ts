import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, reactive } from 'vue';
import RunScriptPopover from '#features/code/fe/features/terminal/RunScriptPopover.vue';
import { announced, button, focused, mount, press, unmountAll } from '../../../../../_support/page.ts';

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

type Script = { id: string; label: string; command: string };
const LISTED = ['Build', 'Test', 'Lint'].map((label) => ({ id: label, label, command: `npm run ${label}` }));
const shown = () => [...document.querySelectorAll('[aria-label^="Move "]')].map((grip) => grip.getAttribute('aria-label')!.slice(5));

/** The popover open on its scripts to be edited, over what `save` stores */
async function edit(props: { scripts: Script[]; save: (scripts: Script[]) => Promise<unknown> }) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  await mount(RunScriptPopover, props);
  button('Run Script').focus();
  await press('Enter');
  await vi.waitFor(() => button('Edit scripts'));
  button('Edit scripts').focus();
  await press('Enter');
}

it('moves a script from its grip', async () => {
  const props = reactive({
    scripts: LISTED,
    save: async (scripts: Script[]) => {
      props.scripts = scripts;
      return { status: 'saved' };
    },
  });
  await edit(props);
  button('Move Lint').focus();

  await press('ArrowUp', { altKey: true });
  await nextTick();
  expect(props.scripts.map(({ label }) => label)).toEqual(['Build', 'Lint', 'Test']);
  expect([focused(), announced()]).toEqual(['Move Lint', 'Lint, 2 of 3']);
});

it('moves a script twice in a row, and saves the order it shows', async () => {
  const saves: { scripts: Script[]; answer: () => void }[] = [];
  const props = reactive({
    scripts: LISTED,
    save: (scripts: Script[]) =>
      new Promise((resolve) => {
        saves.push({
          scripts,
          answer: () => {
            props.scripts = scripts;
            resolve({ status: 'saved' });
          },
        });
      }),
  });
  await edit(props);
  button('Move Lint').focus();

  await press('ArrowUp', { altKey: true });
  await press('ArrowUp', { altKey: true });
  expect(shown()).toEqual(['Lint', 'Build', 'Test']);
  expect(saves, 'the second save waits for the first').toHaveLength(1);

  saves[0]!.answer();
  await vi.waitFor(() => expect(saves).toHaveLength(2));
  saves[1]!.answer();
  await vi.waitFor(() => expect(props.scripts.map(({ label }) => label)).toEqual(['Lint', 'Build', 'Test']));
  expect(shown()).toEqual(['Lint', 'Build', 'Test']);
});

it('shows the stored scripts again when a change is refused', async () => {
  await edit(reactive({ scripts: LISTED, save: async () => ({ status: 'refused', problems: ['It was changed elsewhere'] }) }));
  button('Move Lint').focus();

  await press('ArrowUp', { altKey: true });

  await vi.waitFor(() => expect(shown()).toEqual(['Build', 'Test', 'Lint']));
});
