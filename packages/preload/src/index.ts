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

/**
 * A member of the bridge that hands a callback what the main process tells on `channel`, and answers how to stop. The channel
 * alone says which: from the member it is for, the compiler would hold every channel against every other
 */
function hears<Channel extends keyof MainTells>(channel: Channel): (callback: NoInfer<MainTells[Channel]>) => () => void {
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
    trashItem: asks('shell:trash-item'),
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
    setTabs: tells('browser:set-tabs'),
    setPlace: tells('browser:set-place'),
    navigate: tells('browser:navigate'),
    control: tells('browser:control'),
    setZoom: tells('browser:set-zoom'),
    find: tells('browser:find'),
    focus: tells('browser:focus'),
    getState: asks('browser:get-state'),
    removeDownload: tells('browser:remove-download'),
    clearData: asks('browser:clear-data'),
    onPage: hears('browser:page'),
    onOpen: hears('browser:open'),
    onClose: hears('browser:close'),
    onKey: hears('browser:key'),
    onDownloads: hears('browser:downloads'),
  },
  pageKeys: {
    setShortcuts: tells('browser:set-shortcuts'),
    onPressed: hears('browser:shortcut'),
    giveBack: tells('browser:give-back-keys'),
  },
  attention: {
    set: tells('attention:set'),
    onOpen: hears('attention:open'),
  },
  drafts: {
    read: asks('drafts:read'),
    keep: asks('drafts:keep'),
    onLeft: hears('drafts:left'),
    erase: asks('drafts:erase'),
  },
  protocolAction: {
    onAction: hears('protocol-action'),
  },
  update: {
    get: asks('update:get'),
    onChange: hears('update:changed'),
    onOpen: hears('update:open'),
    install: tells('update:install'),
    cancel: tells('update:cancel'),
    restart: tells('update:restart'),
  },
  tour: {
    open: asks('tour:open'),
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
