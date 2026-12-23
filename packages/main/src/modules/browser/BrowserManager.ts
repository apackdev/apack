import { session, type BrowserWindow } from 'electron';
import { onAsk, onTell } from '../../ipc.ts';
import { BrowserTabManager } from './BrowserTabManager.ts';

/** Answers what windows ask of the browser surface's tabs, which are in the window that asked for them first */
export function installBrowser(): void {
  let tabs: BrowserTabManager | undefined;
  const tabsOf = (window: BrowserWindow) => (tabs ??= new BrowserTabManager(window));

  onAsk('browser:create-tab', (window, url, options) => tabsOf(window).createTab(url, options));
  onAsk('browser:load-tab', (window, tabId) => tabsOf(window).loadTab(tabId));
  onAsk('browser:duplicate-tab', (window, tabId) => tabsOf(window).duplicateTab(tabId));
  onAsk('browser:set-tab-muted', (window, tabId, muted) => tabsOf(window).setTabMuted(tabId, muted));
  onAsk('browser:get-tabs', (window) => tabsOf(window).getAllTabs());
  onAsk('browser:get-active-tab', (window) => tabsOf(window).getActiveTabId());
  onAsk('browser:clear-cache', () => session.fromPartition('persist:browser').clearStorageData());

  onTell('browser:close-tab', (window, tabId) => tabsOf(window).closeTab(tabId));
  onTell('browser:select-tab', (window, tabId) => tabsOf(window).selectTab(tabId));
  onTell('browser:navigate', (window, tabId, url) => tabsOf(window).navigate(tabId, url));
  onTell('browser:go-back', (window, tabId) => tabsOf(window).goBack(tabId));
  onTell('browser:go-forward', (window, tabId) => tabsOf(window).goForward(tabId));
  onTell('browser:reload', (window, tabId) => tabsOf(window).reload(tabId));
  onTell('browser:stop', (window, tabId) => tabsOf(window).stop(tabId));
  onTell('browser:set-bounds', (window, bounds) => tabsOf(window).setBounds(bounds));
  onTell('browser:show', (window) => tabsOf(window).show());
  onTell('browser:hide', (window) => tabsOf(window).hide());
  onTell('browser:toggle-devtools', (window, tabId) => tabsOf(window).toggleDevTools(tabId));
}
