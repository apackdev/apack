import type { BrowserWindow } from 'electron';
import { onAsk, onTell, tellWindows } from '../../ipc.ts';
import { listDownloads } from './downloads.ts';
import { browserSession } from './session.ts';
import { limitSitePermissions } from './site-permissions.ts';
import { createWindowPages, type WindowPages } from './window-pages.ts';

/** Has the in-app browser's pages in the windows that ask for them, each window its own */
export function installBrowser(): void {
  const windows = new Map<BrowserWindow, WindowPages>();

  /** The one session of all the pages, readied for the first of them: Electron has none to give before the app is ready */
  let started: { session: ReturnType<typeof browserSession>; downloads: ReturnType<typeof listDownloads> } | undefined;
  const start = () => {
    if (started) return started;
    const session = browserSession();
    // As a plain browser: some sites turn away one that names itself
    session.setUserAgent(session.getUserAgent().replace(/ (Electron|apack)\/\S+/g, ''));
    limitSitePermissions(session);
    started = { session, downloads: listDownloads(session, (downloads) => tellWindows('browser:downloads', downloads)) };
    return started;
  };

  const pagesOf = (window: BrowserWindow): WindowPages => {
    const known = windows.get(window);
    if (known) return known;
    const pages = createWindowPages(window, () => start().session);
    windows.set(window, pages);
    // The window's page loads anew, and says where its pages go once it has drawn itself
    window.webContents.on('did-navigate', () => pages.setPlace(null));
    // Electron leaves the pages of a view open when its window closes
    window.webContents.once('destroyed', () => {
      windows.delete(window);
      pages.closeAll();
    });
    return pages;
  };

  onTell('browser:set-tabs', (window, tabs, shown) => pagesOf(window).setTabs(tabs, shown));
  onTell('browser:set-place', (window, place) => pagesOf(window).setPlace(place));
  onTell('browser:navigate', (window, tab, url) => pagesOf(window).navigate(tab, url));
  onTell('browser:control', (window, tab, action) => pagesOf(window).control(tab, action));
  onTell('browser:set-zoom', (window, tab, zoom) => pagesOf(window).setZoom(tab, zoom));
  onTell('browser:find', (window, tab, text, step) => pagesOf(window).find(tab, text, step));
  onTell('browser:focus', (window, tab) => pagesOf(window).focus(tab));
  onTell('browser:set-shortcuts', (window, shortcuts) => pagesOf(window).setShortcuts(shortcuts));
  onTell('browser:give-back-keys', (window) => pagesOf(window).giveBackKeys());
  onTell('browser:remove-download', (_window, id) => start().downloads.remove(id));

  onAsk('browser:get-state', (window) => ({ pages: pagesOf(window).state(), downloads: start().downloads.list() }));
  onAsk('browser:clear-data', async () => {
    const { session } = start();
    // Each kind by its name: Electron 44 never says that it is done when it is asked for all of them without
    const storages = ['cookies', 'localstorage', 'indexdb', 'filesystem', 'serviceworkers', 'cachestorage', 'shadercache'] as const;
    await Promise.all([session.clearStorageData({ storages: [...storages] }), session.clearCache()]);
  });
}
