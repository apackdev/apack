// Who the main process hears, and which window it takes a message to be from: the page of an app window, and that one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onAsk, onPort, onTell, tellWindow, tellWindows } from '../src/ipc.ts';
import { openAppWindow } from './app-window.ts';
import { ipcMain, resetElectronStub } from './electron-stub.ts';

/** What else can send a message, beside a window whose own page may */
const OTHERS: [string, () => object][] = [
  ['a frame inside the page', () => ({ ...openAppWindow().message(), senderFrame: {} })],
  [
    'a tab of the in-app browser, a page in a window that is not the window’s own',
    () => {
      const tab = { mainFrame: {}, isDestroyed: () => false, within: openAppWindow().window };
      return { sender: tab, senderFrame: tab.mainFrame };
    },
  ],
  [
    'a page that has gone since',
    () => {
      const { message, close } = openAppWindow();
      close();
      return message();
    },
  ],
];

const warned = () => String(vi.mocked(console.warn).mock.calls);
const failed = () => String(vi.mocked(console.error).mock.calls);

beforeEach(() => {
  resetElectronStub();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('what a window asks', () => {
  it('is answered for the window that asked, whichever one that is', async () => {
    const [first, second] = [openAppWindow(), openAppWindow()];
    onAsk('file:read', async (window, path) => `${path} for the ${window === (second.window as never) ? 'second' : 'first'}`);

    expect(await second.ask('file:read', '/notes.md')).toBe('/notes.md for the second');
    expect(await first.ask('file:read', '/notes.md')).toBe('/notes.md for the first');
  });

  it('rejects with what the answer threw', async () => {
    const { ask } = openAppWindow();
    onAsk('file:read', () => {
      throw new Error('no such file');
    });
    await expect(ask('file:read', '/notes.md')).rejects.toThrow('no such file');
  });

  it.each(OTHERS)('is not answered to %s', (_who, message) => {
    const answer = vi.fn();
    onAsk('file:read', answer);
    expect(() => ipcMain.handlers.get('file:read')!(message(), '/notes.md')).toThrow('Only the page of an app window may ask file:read');
    expect(answer).not.toHaveBeenCalled();
  });
});

describe('what a window tells', () => {
  it('is done for the window that told it, whichever one that is', () => {
    const [first, second] = [openAppWindow(), openAppWindow()];
    const act = vi.fn();
    onTell('zoom:changed', act);
    second.tell('zoom:changed', 1.5);
    first.tell('zoom:changed', 2);
    expect(act.mock.calls).toEqual([
      [second.window, 1.5],
      [first.window, 2],
    ]);
    expect(act.mock.calls[0]![0]).toBe(second.window);
  });

  it('can’t end the app: what throws is logged', () => {
    const { tell } = openAppWindow();
    onTell('zoom:changed', () => {
      throw new TypeError('conversion failure from NaN');
    });
    expect(() => tell('zoom:changed', Number.NaN)).not.toThrow();
    expect(failed()).toContain('[ipc] zoom:changed failed:,TypeError: conversion failure from NaN');
  });

  it.each(OTHERS)('is not done for %s', (_who, message) => {
    const act = vi.fn();
    onTell('window:close', act);
    for (const listener of ipcMain.listeners.get('window:close')!) listener(message());
    expect(act).not.toHaveBeenCalled();
    expect(warned()).toContain('Refused window:close');
  });
});

describe('a port a window sends', () => {
  const port = () => ({ close: vi.fn() });

  it('is taken, open, with what the window sent beside it', () => {
    const { sendPort, window } = openAppWindow();
    const [sent, take] = [port(), vi.fn()];
    onPort('terminal:views', take);
    sendPort('terminal:views', sent, '0123456789ab');
    expect(take.mock.calls).toEqual([[window, sent, '0123456789ab']]);
    expect(sent.close).not.toHaveBeenCalled();
  });

  it('is closed when it could not be taken, which is how the window hears of it', () => {
    const { sendPort } = openAppWindow();
    const sent = port();
    onPort('terminal:views', () => {
      throw new Error('there is no broker');
    });
    sendPort('terminal:views', sent, undefined);
    expect(sent.close).toHaveBeenCalledOnce();
    expect(failed()).toContain('there is no broker');
  });

  it.each(OTHERS)('is closed and not taken from %s', (_who, message) => {
    const [sent, take] = [port(), vi.fn()];
    onPort('terminal:views', take);
    for (const listener of ipcMain.listeners.get('terminal:views')!) listener({ ...message(), ports: [sent] });
    expect(take).not.toHaveBeenCalled();
    expect(sent.close).toHaveBeenCalledOnce();
    expect(warned()).toContain('Refused terminal:views');
  });
});

describe('what the main process tells', () => {
  it('reaches the window it is told to, or every one there is', () => {
    const [first, second] = [openAppWindow(), openAppWindow()];
    tellWindow(first.window as never, 'browser:tab-removed', 3);
    tellWindows('api:status', { type: 'api:error', error: 'no server file' });
    const status = ['api:status', { type: 'api:error', error: 'no server file' }];
    expect(first.told).toEqual([['browser:tab-removed', 3], status]);
    expect(second.told).toEqual([status]);
  });

  it('is for nobody once the window has gone', () => {
    const { window, told, close } = openAppWindow();
    close();
    expect(() => tellWindow(window as never, 'browser:focus-address-bar')).not.toThrow();
    expect(told).toEqual([]);
  });
});
