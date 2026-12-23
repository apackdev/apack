// A window of the app as the main process meets one: a page that asks and tells by the channels of `@app/preload/ipc`,
// and hears what it is told. A case drives the module under test through it, as the window's own page would.
import { EventEmitter } from 'node:events';
import type { WindowAsks, WindowPorts, WindowTells } from '@app/preload/ipc';
import { BrowserWindow, ipcMain } from './electron-stub.ts';

/** Opens a window, found from its page until it is closed. `has` is what else of a `BrowserWindow` the case needs. */
export function openAppWindow<Has extends object>(has: Has = {} as Has) {
  const told: unknown[][] = [];
  const waiting = new Set<() => void>();
  let closed = false;
  const page = Object.assign(new EventEmitter(), {
    mainFrame: {},
    isDestroyed: () => closed,
    send: (...what: unknown[]) => {
      told.push(what);
      for (const look of waiting) look();
    },
  });
  const window = { webContents: page, isDestroyed: () => closed, ...has };
  BrowserWindow.open.push(window);

  /** A message as it arrives from the page, with the ports beside it */
  const message = (...ports: object[]) => ({ sender: page, senderFrame: page.mainFrame, ports });
  const deliver = (channel: string, event: object, ...args: unknown[]) => {
    for (const listener of ipcMain.listeners.get(channel) ?? []) listener(event, ...args);
  };
  return {
    window,
    page,
    /** Everything the page was told, each with its channel first */
    told,
    /** Settles once the page has been told `count` things */
    hears: (count: number) =>
      new Promise<void>((resolve) => {
        const look = () => {
          if (told.length < count) return;
          waiting.delete(look);
          resolve();
        };
        waiting.add(look);
        look();
      }),
    message,
    // What a handler throws is what the ask rejects with, as Electron has it
    ask: async <Channel extends keyof WindowAsks>(channel: Channel, ...asked: Parameters<WindowAsks[Channel]>) =>
      (await ipcMain.handlers.get(channel)!(message(), ...asked)) as Awaited<ReturnType<WindowAsks[Channel]>>,
    tell: <Channel extends keyof WindowTells>(channel: Channel, ...what: Parameters<WindowTells[Channel]>) =>
      deliver(channel, message(), ...what),
    sendPort: <Channel extends keyof WindowPorts>(channel: Channel, port: object, ...what: Parameters<WindowPorts[Channel]>) =>
      deliver(channel, message(port), ...what),
    close: () => {
      closed = true;
      BrowserWindow.open.splice(BrowserWindow.open.indexOf(window), 1);
      page.emit('destroyed');
    },
  };
}
