// What is brought in from a pack's content: what is found in a directory is chosen from, and only that is asked for
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';

const { askPacks } = vi.hoisted(() => ({ askPacks: vi.fn<(name: string, args: object) => Promise<unknown>>() }));
vi.mock('@/transport/packs', () => ({ askPacks }));

import PackContentImport from '@/views/settings/pages/PackContentImport.vue';

const PREVIEW = {
  directory: '/packs/one/content',
  packId: 'one',
  content: {
    actions: [{ key: 'Build' }, { key: 'Test', description: 'Runs the specs' }],
    notes: [{ key: 'Ideas', childCount: 3 }],
    prompts: [],
  },
  unavailable: ['timers'],
};

const count = (created: number) => ({ created, updated: 0, skipped: 0 });

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let stopHost: () => void;
beforeEach(async () => {
  stopHost = startFeTestRuntime({ prompts: fakePrompts() });
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: { fileUtils: { selectPath: async () => PREVIEW.directory }, shell: {} },
  });
  askPacks.mockImplementation(async (name) =>
    name === 'previewContent' ? PREVIEW : { result: { actions: count(1), flows: count(0) }, errors: [] },
  );
  await mount(PackContentImport);
  await click('button', 'Import pack content…');
});
afterEach(() => {
  unmountAll();
  stopHost();
  askPacks.mockReset();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});
const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const imported = () => askPacks.mock.calls.filter(([name]) => name === 'importContent').map(([, args]) => args);

it('brings in all there is unless the person says otherwise', async () => {
  expect(document.body.textContent).toContain('Can’t be imported: Timers');
  await click('button', 'Import 3 items');
  expect(imported()).toEqual([
    {
      directory: PREVIEW.directory,
      include: { actions: null, notes: null, prompts: [] },
      mode: 'replace-on-collision',
      restartBrain: false,
    },
  ]);
  expect(document.body.textContent).toContain('Actions: 1 added, 0 replaced, 0 skipped');
  expect(document.body.textContent).not.toContain('Flows:');
});

it('brings in the kinds and the items that are chosen, the way that is', async () => {
  await click('checkbox', 'Notes');
  await click('button', 'Actions, one by one');
  await click('checkbox', 'Build');
  expect((byRole('checkbox', 'Actions') as HTMLInputElement).indeterminate).toBe(true);
  await click('radio', 'Keep');
  await click('checkbox', 'Restart the brain afterwards');
  await click('button', 'Import 1 item');
  expect(imported()).toEqual([
    {
      directory: PREVIEW.directory,
      include: { actions: ['Test'], notes: [], prompts: [] },
      mode: 'keep-existing',
      restartBrain: true,
    },
  ]);
});

it('has nothing to import once nothing is chosen, and brings nothing in when it is left', async () => {
  await click('checkbox', 'Notes');
  await click('checkbox', 'Actions');
  expect((byRole('button', 'Import 0 items') as HTMLButtonElement).disabled).toBe(true);
  await click('button', 'Cancel');
  expect(imported()).toEqual([]);
  expect(document.body.textContent).not.toContain('Notes');
});

it('says what could not be brought in', async () => {
  askPacks.mockResolvedValueOnce({ result: {}, errors: ['Flow “Nightly” uses the action “Deploy”, which isn’t there'] });
  await click('button', 'Import 3 items');
  expect(document.querySelector('[role="status"]')!.textContent).toContain('Flow “Nightly” uses the action “Deploy”');
});
