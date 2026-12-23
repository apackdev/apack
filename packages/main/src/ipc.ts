// How the main process hears the app's windows and speaks to them, by the tables of `@app/preload/ipc`.
//
// **A handler is given the window that sent the message, and acts on that one**: which window has the focus says nothing
// about which one asked. Only an app window's own page is heard (`appWindowOf`), so no handler checks who it was. And
// what a page sends can't end this process: a handler that throws fails the ask, or is logged where nobody asked.
import { BrowserWindow, ipcMain, type IpcMainEvent, type MessagePortMain } from 'electron';
import type { MainTells, WindowAsks, WindowPorts, WindowTells } from '@app/preload/ipc';
import { appWindowOf } from './app-window.ts';

type Answer<Channel extends keyof WindowAsks> = Awaited<ReturnType<WindowAsks[Channel]>>;

/** Answers what a window asks on `channel`. What `answer` throws is what the window's ask rejects with. */
export function onAsk<Channel extends keyof WindowAsks>(
  channel: Channel,
  answer: (window: BrowserWindow, ...asked: Parameters<WindowAsks[Channel]>) => Answer<Channel> | Promise<Answer<Channel>>,
): void {
  ipcMain.handle(channel, (event, ...asked) => {
    const window = appWindowOf(event);
    if (!window) throw new Error(`Only the page of an app window may ask ${channel}`);
    return answer(window, ...(asked as Parameters<WindowAsks[Channel]>));
  });
}

/** Does what a window tells on `channel` */
export function onTell<Channel extends keyof WindowTells>(
  channel: Channel,
  act: (window: BrowserWindow, ...told: Parameters<WindowTells[Channel]>) => void,
): void {
  ipcMain.on(channel, (event, ...told) => {
    heard(channel, event, (window) => act(window, ...(told as Parameters<WindowTells[Channel]>)));
  });
}

/** Takes the port a window sends on `channel`. It is `take`'s from then on, unless that throws, which closes it. */
export function onPort<Channel extends keyof WindowPorts>(
  channel: Channel,
  take: (window: BrowserWindow, port: MessagePortMain, ...told: Parameters<WindowPorts[Channel]>) => void,
): void {
  ipcMain.on(channel, (event, ...told) => {
    const [port] = event.ports;
    if (!port) return;
    if (!heard(channel, event, (window) => take(window, port, ...(told as Parameters<WindowPorts[Channel]>)))) port.close();
  });
}

/** Whether `act` was done for the window whose page sent a message, saying in the log why it was not */
function heard(channel: string, event: IpcMainEvent, act: (window: BrowserWindow) => void): boolean {
  const window = appWindowOf(event);
  if (!window) {
    console.warn(`[ipc] Refused ${channel}: it is not from the page of an app window`);
    return false;
  }
  try {
    act(window);
    return true;
  } catch (error) {
    console.error(`[ipc] ${channel} failed:`, error);
    return false;
  }
}

/** Tells `window` something on `channel`. One that has gone is told nothing. */
export function tellWindow<Channel extends keyof MainTells>(
  window: BrowserWindow,
  channel: Channel,
  ...told: Parameters<MainTells[Channel]>
): void {
  if (!window.isDestroyed()) window.webContents.send(channel, ...told);
}

/** Tells every window something on `channel` */
export function tellWindows<Channel extends keyof MainTells>(channel: Channel, ...told: Parameters<MainTells[Channel]>): void {
  for (const window of BrowserWindow.getAllWindows()) tellWindow(window, channel, ...told);
}
