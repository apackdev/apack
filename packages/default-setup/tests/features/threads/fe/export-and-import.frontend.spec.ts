// Taking the threads out of the app and in again, from their settings: what came of it is said where it was asked for
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { byRole, fakePrompts, mount, settle, startFeTestRuntime, stopFeTestRuntime, unmountAll } from '@apackdev/sdk/testing/fe';
import ExportAndImport from '#features/threads/fe/settings/ExportAndImport.vue';

const run = vi.hoisted(() => ({ export: vi.fn(), import: vi.fn() }));
vi.mock('#generated/fe.ts', async (load) => ({ ...(await load<object>()), useFeature: () => ({ run }) }));

beforeEach(async () => {
  startFeTestRuntime({ prompts: fakePrompts() });
  vi.stubGlobal('electronAPI', { fileUtils: { selectPath: async () => '/work/threads' }, shell: { showItemInFolder() {} } });
  await mount(ExportAndImport);
});
afterEach(() => {
  unmountAll();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
const click = async (name: string) => {
  byRole('button', name).click();
  await settle();
};

it('writes them to the folder that is chosen, and says how many', async () => {
  run.export.mockResolvedValue({ ok: true, value: { threadCount: 1200, filePath: '/work/threads/exported-threads.json' } });
  await click('Export threads…');
  expect(run.export).toHaveBeenCalledWith({ directory: '/work/threads' });
  expect(document.body.textContent).toContain('Exported 1,200 threads');
});

it('takes them in from there, and names each that was left out', async () => {
  run.import.mockResolvedValue({ ok: true, value: { count: 1, errors: ['"Fix the build" has no messages'] } });
  await click('Import threads…');
  expect(run.import).toHaveBeenCalledWith({ directory: '/work/threads' });
  expect(document.body.textContent).toContain('Imported 1 thread');
  expect(document.body.textContent).toContain('"Fix the build" has no messages');
});

it('says why nothing was done', async () => {
  run.import.mockResolvedValue({ ok: false, failure: { kind: 'failed', message: 'There are no exported threads in that folder' } });
  await click('Import threads…');
  expect(document.body.textContent).toContain('There are no exported threads in that folder');
});
