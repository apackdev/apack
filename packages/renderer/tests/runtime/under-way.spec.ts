// What ends with the app, as a window has it: from the features, and from the in-app browser, whose downloads are the main
// process's.
import { afterEach, expect, it, vi } from 'vitest';
import { effectScope } from 'vue';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import type { BrowserDownload } from '@apackdev/sdk/fe';
import { useUnderWay } from '@/runtime/under-way';

const backend = vi.hoisted(() => ({ says: undefined as unknown as (update: ViewUpdate) => void }));
vi.mock('@/runtime/catalog', () => ({
  windowCatalog: { offers: () => [{ ref: 'mine/flows', label: 'Flows', views: ['underWay'] }], subscribe: () => () => {} },
}));
vi.mock('@/transport/client', () => ({
  feClient: { watchView: (_view: unknown, hear: typeof backend.says) => ((backend.says = hear), () => {}) },
}));
afterEach(() => vi.unstubAllGlobals());

const download = (path: string, state: BrowserDownload['state']): BrowserDownload => ({ id: 1, path, state, received: 1, total: 2 });

it('is what the features say and the downloads under way, by the name of the file', async () => {
  let changed: (downloads: BrowserDownload[]) => void = () => {};
  const downloads = [download('/Users/me/Downloads/ubuntu.iso', 'progressing'), download('/Users/me/Downloads/notes.txt', 'completed')];
  const browser = {
    getState: () => Promise.resolve({ pages: {}, downloads }),
    onDownloads: (callback: typeof changed) => ((changed = callback), () => {}),
  };
  vi.stubGlobal('electronAPI', { browser });
  const scope = effectScope();
  const underWay = scope.run(useUnderWay)!;
  expect(underWay.value).toEqual({ lines: [], isComplete: false });
  backend.says({ ok: true, value: ['The flow “Nightly”'], commit: 0 });
  expect(underWay.value, 'the downloads are still to be heard of').toEqual({ lines: ['The flow “Nightly”'], isComplete: false });
  await Promise.resolve();
  expect(underWay.value).toEqual({ lines: ['The flow “Nightly”', 'The download of “ubuntu.iso”'], isComplete: true });
  changed([download('C:\\Users\\me\\setup.exe', 'progressing')]);
  expect(underWay.value.lines).toEqual(['The flow “Nightly”', 'The download of “setup.exe”']);
  scope.stop();
});

it('keeps the downloads it was told of while it still waited for the answer to its question', async () => {
  let changed: (downloads: BrowserDownload[]) => void = () => {};
  const browser = {
    getState: () => Promise.resolve({ pages: {}, downloads: [] }),
    onDownloads: (callback: typeof changed) => ((changed = callback), () => {}),
  };
  vi.stubGlobal('electronAPI', { browser });
  const scope = effectScope();
  const underWay = scope.run(useUnderWay)!;
  changed([download('/Users/me/Downloads/ubuntu.iso', 'progressing')]);
  await Promise.resolve();
  expect(underWay.value.lines).toEqual(['The download of “ubuntu.iso”']);
  scope.stop();
});

it('is what the features say where there is no in-app browser', () => {
  vi.stubGlobal('electronAPI', undefined);
  const scope = effectScope();
  const underWay = scope.run(useUnderWay)!;
  backend.says({ ok: true, value: [], commit: 0 });
  expect(underWay.value).toEqual({ lines: [], isComplete: true });
  scope.stop();
});
