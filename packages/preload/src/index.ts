import { contextBridge, ipcRenderer, webFrame, webUtils, type IpcRendererEvent } from 'electron';
import type { _HostBridge } from '@apackdev/sdk/fe';
import { createBackendPortBridge } from './backend-port.ts';
import type { MainTells, WindowAsks, WindowPorts, WindowTells } from './ipc.ts';
import { createTerminalViewStream } from './terminal-views.ts';

/** A member of the bridge that asks the main process on `channel` */
function asks<Channel extends keyof WindowAsks>(channel: Channel): WindowAsks[Channel] {
  return ((...asked: unknown[]) => ipcRenderer.invoke(channel, ...asked)) as WindowAsks[Channel];
}

/** A member of the bridge that tells the main process something on `channel` */
function tells<Channel extends keyof WindowTells>(channel: Channel): WindowTells[Channel] {
  return ((...told: unknown[]) => ipcRenderer.send(channel, ...told)) as WindowTells[Channel];
}

/** A member of the bridge that hands a callback what the main process tells on `channel`, and answers how to stop */
function hears<Channel extends keyof MainTells>(channel: Channel): (callback: MainTells[Channel]) => () => void {
  return (callback) => {
    const listener = (_event: IpcRendererEvent, ...heard: unknown[]) => (callback as (...heard: unknown[]) => void)(...heard);
    ipcRenderer.on(channel, listener);
    // Answers nothing: what `removeListener` answers is the whole of the window's IPC, which would reach the page
    return () => {
      ipcRenderer.removeListener(channel, listener);
    };
  };
}

/**
 * **The whole bridge, held to its one declaration.** `satisfies` is the gate in both directions: a member exposed and
 * not declared is an excess property, and one declared and not exposed is missing.
 *
 * `_HostBridge` rather than the pack-facing view, since what a window has is the whole of it; which members pack authors
 * are pointed at is `PackFacingBridge`'s business, one declaration away.
 */
const electronAPI = {
  windowControls: {
    minimize: tells('window:minimize'),
    maximize: tells('window:maximize'),
    close: tells('window:close'),
  },
  surfaces: {
    popout: asks('surface:popout'),
  },
  fileUtils: {
    selectDirectory: asks('dialog:select-directory'),
    selectPath: asks('dialog:select-path'),
    readFile: asks('file:read'),
    readFileBase64: asks('file:read-base64'),
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },
  shell: {
    openExternal: asks('shell:open-external'),
    openTerminalLink: asks('shell:open-terminal-link'),
    showItemInFolder: asks('shell:show-item-in-folder'),
    openPath: asks('shell:open-path'),
  },
  clipboard: {
    writeText: asks('clipboard:write-text'),
  },
  notify: {
    show: asks('notify:show'),
  },
  media: {
    upload: asks('media:upload'),
  },
  speechRecognition: {
    isAvailable: asks('speech:is-available'),
    start: asks('speech:start'),
    stop: asks('speech:stop'),
    onEvent: hears('speech:event'),
  },
  zoom: {
    getZoomFactor: () => webFrame.getZoomFactor(),
    notifyZoomChanged: tells('zoom:changed'),
  },
  apiStatus: {
    getStatus: asks('api:get-status'),
    openLogFile: asks('api:open-log-file'),
    reload: asks('app:reload'),
    relaunch: asks('app:relaunch'),
    onEvent: hears('api:status'),
  },
  rendererLog: {
    write: asks('renderer-log:write'),
  },
  browser: {
    createTab: asks('browser:create-tab'),
    loadTab: asks('browser:load-tab'),
    duplicateTab: asks('browser:duplicate-tab'),
    setTabMuted: asks('browser:set-tab-muted'),
    getTabs: asks('browser:get-tabs'),
    getActiveTab: asks('browser:get-active-tab'),
    clearCache: asks('browser:clear-cache'),
    closeTab: tells('browser:close-tab'),
    selectTab: tells('browser:select-tab'),
    navigate: tells('browser:navigate'),
    goBack: tells('browser:go-back'),
    goForward: tells('browser:go-forward'),
    reload: tells('browser:reload'),
    stop: tells('browser:stop'),
    setBounds: tells('browser:set-bounds'),
    show: tells('browser:show'),
    hide: tells('browser:hide'),
    toggleDevTools: tells('browser:toggle-devtools'),
    onTabCreated: hears('browser:tab-created'),
    onTabRemoved: hears('browser:tab-removed'),
    onTabUpdated: hears('browser:tab-updated'),
    onActiveTabChanged: hears('browser:active-tab-changed'),
    onFocusAddressBar: hears('browser:focus-address-bar'),
  },
  protocolAction: {
    onAction: hears('protocol-action'),
  },
  terminal: {
    // The window makes the channel and keeps this end, so what it sends before the main process has reached the broker
    // waits in the port rather than here
    views: (target) => {
      const { port1, port2 } = new MessageChannel();
      ipcRenderer.postMessage('terminal:views' satisfies keyof WindowPorts, target, [port2]);
      return createTerminalViewStream(port1);
    },
  },
  backendPort: createBackendPortBridge(ipcRenderer, typeof window === 'undefined' ? undefined : window),
  rendererReady: tells('renderer:ready'),
  startupId: process.argv.find((arg) => arg.startsWith('--startup-id='))?.split('=')[1],
} satisfies _HostBridge;

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
