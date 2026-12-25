import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { App, BrowserWindow } from 'electron';

const environment = vi.hoisted(() => ({ env: 'test', urlScheme: 'apack' }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

import { openAppLinks, relaunchWithoutLink } from '../src/modules/app-links.ts';

const LINK = 'apack://install?pack=fixture%2Fpack%40v1.0.0';
const ACTION = { action: 'install', params: { pack: 'fixture/pack@v1.0.0' } };

const send = vi.fn();
const mainWindow = { isDestroyed: () => false, webContents: { send } } as unknown as BrowserWindow;
const argv = process.argv;
beforeEach(() => {
  environment.env = 'test';
  send.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
});

function launch(openMainWindow = () => Promise.resolve(mainWindow)) {
  const app = Object.assign(new EventEmitter(), { setAsDefaultProtocolClient: vi.fn() });
  openAppLinks(app as unknown as App, openMainWindow);
  return app;
}

it('receives install links in an isolated test without claiming the system protocol', async () => {
  const app = launch();
  expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalled();
  const preventDefault = vi.fn();
  app.emit('open-url', { preventDefault }, LINK);
  expect(preventDefault).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('protocol-action', ACTION));
});

it('registers the protocol for ordinary app builds', () => {
  environment.env = 'production';
  expect(launch().setAsDefaultProtocolClient).toHaveBeenCalledWith('apack');
});

it('opens a link a second launch was given', async () => {
  launch().emit('second-instance', {}, ['/apack', '--flag', LINK]);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('protocol-action', ACTION));
});

it('is started again without the link that launched it, which it has opened', () => {
  process.argv = ['/apack', '--flag', LINK];
  const relaunch = vi.fn();

  relaunchWithoutLink({ relaunch });

  expect(relaunch.mock.calls).toEqual([[{ args: ['--flag'] }]]);
});

it('opens the link that launched the app, once its window is there to take it', async () => {
  process.argv = ['/apack', LINK];
  const window = Promise.withResolvers<BrowserWindow>();
  launch(() => window.promise);
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
  window.resolve(mainWindow);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('protocol-action', ACTION));
});

it.each([
  ['there is no window to open it in', LINK, () => Promise.reject<BrowserWindow>(new Error('The page is missing'))],
  ['it is no address', 'apack://in stall?pack=x', () => Promise.resolve(mainWindow)],
])('says in the log that a link was not opened when %s', async (_why, link, openMainWindow) => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  launch(openMainWindow).emit('open-url', { preventDefault: () => {} }, link);
  await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('[links] Failed to open', link, expect.any(Error)));
  expect(send).not.toHaveBeenCalled();
});
