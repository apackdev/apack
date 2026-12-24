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
    memos: [{ key: 'Milk' }, { key: 'Paint', description: 'For the shed' }],
    boards: [{ key: 'Ideas', childCount: 3 }],
    labels: [],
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
    name === 'previewContent' ? PREVIEW : { result: { memos: count(1), labels: count(0) }, errors: [] },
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
      include: { memos: null, boards: null, labels: [] },
      mode: 'replace-on-collision',
    },
  ]);
  expect(document.body.textContent).toContain('Memos: 1 added, 0 replaced, 0 skipped');
  expect(document.body.textContent).not.toContain('Labels:');
});

it('brings in the kinds and the items that are chosen, the way that is', async () => {
  await click('checkbox', 'Boards');
  await click('button', 'Memos, one by one');
  await click('checkbox', 'Milk');
  expect((byRole('checkbox', 'Memos') as HTMLInputElement).indeterminate).toBe(true);
  await click('radio', 'Keep');
  await click('button', 'Import 1 item');
  expect(imported()).toEqual([
    {
      directory: PREVIEW.directory,
      include: { memos: ['Paint'], boards: [], labels: [] },
      mode: 'keep-existing',
    },
  ]);
});

it('has nothing to import once nothing is chosen, and brings nothing in when it is left', async () => {
  await click('checkbox', 'Boards');
  await click('checkbox', 'Memos');
  expect((byRole('button', 'Import 0 items') as HTMLButtonElement).disabled).toBe(true);
  await click('button', 'Cancel');
  expect(imported()).toEqual([]);
  expect(document.body.textContent).not.toContain('Boards');
});

it('says what could not be brought in', async () => {
  askPacks.mockResolvedValueOnce({ result: {}, errors: ['The board “Ideas” is in a list that isn’t there'] });
  await click('button', 'Import 3 items');
  expect(document.querySelector('[role="status"]')!.textContent).toContain('The board “Ideas” is in a list that isn’t there');
});
