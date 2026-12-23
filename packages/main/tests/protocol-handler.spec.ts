import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import type { MainModuleScope } from '../src/MainModuleScope.ts';

const fixture = vi.hoisted(() => ({ context: { env: 'test', urlScheme: 'apack' } }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => fixture.context }));

import { createProtocolHandler, relaunchWithoutLink } from '../src/modules/ProtocolHandler.ts';

const LINK = 'apack://install?pack=fixture%2Fpack%40v1.0.0';
const ACTION = { action: 'install', params: { pack: 'fixture/pack@v1.0.0' } };

const send = vi.fn();
const mainWindow = { isDestroyed: () => false, webContents: { send } } as unknown as BrowserWindow;
const argv = process.argv;
beforeEach(() => {
  fixture.context.env = 'test';
  send.mockClear();
});
afterEach(() => {
  process.argv = argv;
});

function enable(openMainWindow = () => Promise.resolve(mainWindow)) {
  const app = Object.assign(new EventEmitter(), { setAsDefaultProtocolClient: vi.fn() });
  createProtocolHandler({ openMainWindow }).enable({ app } as unknown as MainModuleScope);
  return app;
}

it('receives install links in an isolated test without claiming the system protocol', async () => {
  const app = enable();
  expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalled();
  const preventDefault = vi.fn();
  app.emit('open-url', { preventDefault }, LINK);
  expect(preventDefault).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('protocol-action', ACTION));
});

it('registers the protocol for ordinary app builds', () => {
  fixture.context.env = 'production';
  expect(enable().setAsDefaultProtocolClient).toHaveBeenCalledWith('apack');
});

it('opens a link a second launch was given', async () => {
  enable().emit('second-instance', {}, ['/apack', '--flag', LINK]);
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
  enable(() => window.promise);
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
  window.resolve(mainWindow);
  await vi.waitFor(() => expect(send).toHaveBeenCalledWith('protocol-action', ACTION));
});
