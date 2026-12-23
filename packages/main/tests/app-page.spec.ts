import { beforeEach, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';

const app = vi.hoisted(() => ({ env: 'production' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => app }));
const { loadAppPage } = await import('../src/app-page.ts');

const loadURL = vi.fn();
const loadFile = vi.fn();
const window = { loadURL, loadFile } as unknown as BrowserWindow;
const BUILT = { directory: '/app/renderer/dist/' };
beforeEach(() => vi.clearAllMocks());

it.each(['production', 'beta', 'preview', 'test'])('loads the page with the packaged policy in the %s environment', async (env) => {
  app.env = env;
  await loadAppPage(window, BUILT, { popout: 'surface' });
  expect(loadFile.mock.calls).toEqual([['/app/renderer/dist/index.html', { query: { popout: 'surface' } }]]);
});

it('loads the page that lets in a dev server only in the development environment', async () => {
  app.env = 'development';
  await loadAppPage(window, BUILT);
  expect(loadFile.mock.calls).toEqual([['/app/renderer/dist/index.development.html', { query: {} }]]);
});

it("loads the dev server's page, which is told the same things", async () => {
  await loadAppPage(window, new URL('http://127.0.0.1:5173/'), { popout: 'surface', surfaceId: 'default-setup/notes' });
  expect(loadURL.mock.calls).toEqual([['http://127.0.0.1:5173/?popout=surface&surfaceId=default-setup%2Fnotes']]);
  expect(loadFile).not.toHaveBeenCalled();
});
