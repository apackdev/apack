// @vitest-environment jsdom
// One way to bring something in or write it out: where is asked for, how it went is said, here or in a notice
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h } from 'vue';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import TransferPanel, { type TransferResult } from '../../src/components/TransferPanel.vue';

const originalElectron = Object.getOwnPropertyDescriptor(window, 'electronAPI');
let prompts: ReturnType<typeof fakePrompts>;
let stopHost: () => void;
let path: string | null;
const selectPath = vi.fn(async (_options: { type: string }) => path);
const showItemInFolder = vi.fn();
beforeEach(() => {
  path = '/work/notes';
  prompts = fakePrompts();
  stopHost = startFeTestRuntime({ prompts });
  Object.defineProperty(window, 'electronAPI', { configurable: true, value: { fileUtils: { selectPath }, shell: { showItemInFolder } } });
});
afterEach(() => {
  unmountAll();
  stopHost();
  vi.clearAllMocks();
  if (originalElectron) Object.defineProperty(window, 'electronAPI', originalElectron);
  else Reflect.deleteProperty(window, 'electronAPI');
});
const click = async (role: string, name: string) => {
  byRole(role, name).click();
  await settle();
};
const said = () => document.querySelector('[role="status"]')!.textContent;

it('writes to the folder that is chosen, in the format that is, and says where it is', async () => {
  const run = vi.fn(async (): Promise<TransferResult> => ({ done: '12 notes exported', path: '/work/notes/export.json' }));
  await mount(TransferPanel, {
    kind: 'export',
    label: 'Export notes',
    formats: [
      { value: 'markdown', label: 'Markdown' },
      { value: 'json', label: 'JSON' },
    ],
    run,
  });
  await click('radio', 'JSON');
  await click('button', 'Export notes…');
  expect(selectPath).toHaveBeenCalledWith({ type: 'directory' });
  expect(run).toHaveBeenCalledWith({ path: '/work/notes', format: 'json' });
  expect(said()).toContain('12 notes exported');
  await click('button', 'Show in folder');
  expect(showItemInFolder).toHaveBeenCalledWith('/work/notes/export.json');
});

it('does nothing when no place is chosen', async () => {
  path = null;
  const run = vi.fn();
  await mount(TransferPanel, { kind: 'import', label: 'Import notes', from: 'file', run });
  await click('button', 'Import notes…');
  expect(selectPath).toHaveBeenCalledWith({ type: 'file' });
  expect(run).not.toHaveBeenCalled();
});

it('says what stayed behind, and why it failed', async () => {
  const run = vi
    .fn<() => Promise<TransferResult>>()
    .mockResolvedValueOnce({ done: '3 notes imported', details: ['1 replaced'], problems: ['b.md has no title'] })
    .mockResolvedValueOnce({ failed: 'No notes in this folder' })
    .mockRejectedValueOnce(new Error('The backend is gone'));
  await mount(TransferPanel, { kind: 'import', label: 'Import notes', run });
  for (const words of [
    ['3 notes imported', '1 replaced', 'b.md has no title'],
    ['Import failed', 'No notes in this folder'],
    ['Import failed', 'The backend is gone'],
  ]) {
    await click('button', 'Import notes…');
    for (const word of words) expect(said()).toContain(word);
  }
  expect(said()).not.toContain('3 notes imported');
});

it('has what is found looked at before it is brought in', async () => {
  const run = vi.fn(async (): Promise<TransferResult> => ({ done: 'Done' }));
  const props = {
    kind: 'import',
    label: 'Import notes',
    look: async (from: string) => ({ from, notes: 3 }),
    action: 'Import 3 notes',
    run,
  };
  await mount(TransferPanel, props, {
    choose: ({ found }: { found: { from: string; notes: number } }) => h('p', `${found.notes} in ${found.from}`),
  });
  await click('button', 'Import notes…');
  expect(document.body.textContent).toContain('3 in /work/notes');
  await click('button', 'Cancel');
  expect(document.body.textContent).not.toContain('3 in /work/notes');
  expect(run).not.toHaveBeenCalled();
  await click('button', 'Import notes…');
  await click('button', 'Import 3 notes');
  expect(run).toHaveBeenCalledWith({ path: '/work/notes', format: '', found: { from: '/work/notes', notes: 3 } });
  expect(document.body.textContent).not.toContain('3 in /work/notes');
  expect(said()).toContain('Done');
});

it.each<[string, TransferResult, object]>([
  ['it is done', { done: '12 notes imported' }, { kind: 'success', title: '12 notes imported' }],
  ['some of it is', { done: '11 notes imported', problems: ['One wasn’t'] }, { kind: 'warning', title: '11 notes imported' }],
  ['it failed', { failed: 'No notes in this folder' }, { kind: 'error', title: "Couldn't import notes", text: 'No notes in this folder' }],
])('says how it went in a notice when nobody is on its page any more: %s', async (_what, result, notice) => {
  let finish!: (result: TransferResult) => void;
  await mount(TransferPanel, { kind: 'import', label: 'Import notes', run: () => new Promise((resolve) => (finish = resolve)) });
  await click('button', 'Import notes…');
  unmountAll();
  finish(result);
  await settle();
  expect(prompts.notices).toMatchObject([notice]);
});
