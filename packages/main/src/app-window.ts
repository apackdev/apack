import { BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';

/**
 * The app window whose page sent a message, or null when anything else did: a frame inside the page, a page that has
 * gone since, or a tab of the in-app browser, which is a view in a window and not the window's own page.
 */
export function appWindowOf({
  sender,
  senderFrame,
}: Pick<IpcMainEvent | IpcMainInvokeEvent, 'sender' | 'senderFrame'>): BrowserWindow | null {
  if (sender.isDestroyed() || senderFrame !== sender.mainFrame) return null;
  const window = BrowserWindow.fromWebContents(sender);
  return window?.webContents === sender ? window : null;
}

/** Whether this run's windows appear at all: Playwright's stay off the person's screen unless it says otherwise */
export const windowsAppear = (): boolean => process.env.PLAYWRIGHT_TEST !== 'true' || process.env.PLAYWRIGHT_VISIBLE === '1';

/** Brings `window` to the front, unless it has been closed or this run's windows don't appear */
export function showWindow(window: BrowserWindow): void {
  if (window.isDestroyed() || !windowsAppear()) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}
