import type { App, BrowserWindow } from 'electron';
import { onAsk } from '../ipc.ts';
import { logRenderer, logRendererFatal } from './api-server/logger.ts';

/** Keeps in the renderer's log what the pages of windows write there, what they print, and what becomes of them */
export function installRendererLog(app: App): void {
  onAsk('renderer-log:write', (_window, { level = 'info', source = 'renderer', message = '', stack, meta, fatal = level === 'error' }) => {
    const entry = { source, message, stack, meta };
    if (fatal) logRendererFatal(message || 'renderer error', entry);
    else logRenderer(level, entry);
  });

  app.on('browser-window-created', (_event, window) => logPage(window));

  // The processes pages share, the GPU's and the network service's: Electron reports one that died of the app, never of
  // a window. A page's own is its `render-process-gone`.
  app.on('child-process-gone', (_event, details) => {
    logRendererFatal('child process gone', { source: 'app.child-process-gone', details });
  });
}

const LEVELS = { debug: 'debug', info: 'info', warning: 'warn', error: 'error' } as const;

function logPage(window: BrowserWindow): void {
  const { id: windowId, webContents: page } = window;

  page.on('console-message', ({ level, message, lineNumber: line, sourceId }) => {
    logRenderer(LEVELS[level], { source: 'webContents.console', windowId, message, line, sourceId });
  });
  page.on('render-process-gone', (_event, details) => {
    logRendererFatal('render process gone', { source: 'webContents.render-process-gone', windowId, details });
  });
  page.on('unresponsive', () => {
    logRendererFatal('renderer window unresponsive', { source: 'webContents.unresponsive', windowId });
  });
  page.on('responsive', () => {
    logRenderer('info', { source: 'webContents.responsive', windowId, message: 'renderer window responsive' });
  });
  page.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    const entry = { source: 'webContents.did-fail-load', windowId, errorCode, errorDescription, validatedURL, isMainFrame };
    if (isMainFrame) logRendererFatal('renderer failed to load main frame', entry);
    else logRenderer('warn', entry);
  });
  page.on('preload-error', (_event, preloadPath, { message, stack }) => {
    logRendererFatal('renderer preload error', { source: 'webContents.preload-error', windowId, preloadPath, message, stack });
  });
}
