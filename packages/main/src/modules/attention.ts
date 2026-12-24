// What needs the person, told outside the app's windows: a notification for each while they are in another app, and how
// many wait on the app's own icon. Every window lists the same things, so what they list is taken together.
import { app, BrowserWindow, Notification } from 'electron';
import type { WindowTells } from '@app/preload/ipc';
import { windowsAppear } from '../app-window.ts';
import { onTell, tellWindow } from '../ipc.ts';
import { MAX_NOTIFICATION_BODY, MAX_NOTIFICATION_TITLE } from './notify-access.ts';

type Listed = Parameters<WindowTells['attention:set']>;

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** Tells of what the windows list. One whose notification is clicked is gone to in the main window, which that opens */
export function tellOfAttention(openMainWindow: () => Promise<BrowserWindow>): void {
  /** What each window lists, for as long as it has its page */
  const listed = new Map<BrowserWindow, Listed>();
  /** All that was told of or came while the person was in the app, by its key: neither is told again */
  const known = new Set<string>();
  /** The notifications there are, which end with what they are of */
  const shown = new Map<string, Notification>();

  const goTo = async (key: string) => {
    try {
      tellWindow(await openMainWindow(), 'attention:open', key);
    } catch (error) {
      console.error('[attention] The window could not be opened for', key, error);
    }
  };

  const update = () => {
    const windows = [...listed.values()];
    const notices = new Map(windows.flatMap(([notices]) => notices.map((notice) => [notice.key, notice])));
    for (const [key, notification] of shown) {
      if (notices.has(key)) continue;
      notification.close();
      shown.delete(key);
    }
    const isAway = BrowserWindow.getFocusedWindow() === null && windowsAppear() && Notification.isSupported();
    for (const { key, title, body } of notices.values()) {
      if (known.has(key)) continue;
      known.add(key);
      if (!isAway) continue;
      const notification = new Notification({ title: cut(title, MAX_NOTIFICATION_TITLE), body: cut(body, MAX_NOTIFICATION_BODY) });
      notification.on('click', () => void goTo(key));
      notification.show();
      shown.set(key, notification);
    }
    app.setBadgeCount(Math.max(0, ...windows.map(([, waiting]) => waiting)));
  };

  onTell('attention:set', (window, ...now) => {
    if (!listed.has(window)) {
      window.webContents.once('destroyed', () => {
        listed.delete(window);
        update();
      });
    }
    listed.set(window, now);
    update();
  });
}
