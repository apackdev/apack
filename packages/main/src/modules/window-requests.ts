// What a page asks of this process for the person using it: its window's buttons, the files they choose, and what the
// system does for them. What may be opened, copied or shown is decided in the module that does it.
import * as fs from 'node:fs/promises';
import { app, dialog, shell, type BrowserWindow, type OpenDialogOptions } from 'electron';
import { onAsk, onTell } from '../ipc.ts';
import { writeClipboardText } from './clipboard-access.ts';
import { createNotifier } from './notify-access.ts';
import { openExternalUrl, openFilePath, trashFile } from './shell-access.ts';
import { openTerminalLink } from './terminal-link-access.ts';

/** Answers every window's requests, each for the window that made it */
export function answerWindowRequests(): void {
  onTell('window:minimize', (window) => window.minimize());
  onTell('window:maximize', (window) => (window.isMaximized() ? window.unmaximize() : window.maximize()));
  onTell('window:close', (window) => window.close());
  onTell('zoom:changed', placeWindowButtons);

  onAsk('dialog:select-directory', async (window) => (await choosePaths(window, 'Select Directory', ['openDirectory']))[0] ?? null);
  onAsk('dialog:select-path', async (window, { type, allowMultiple = false } = { type: 'file' }) => {
    const properties: PathProperties = [...PICKER[type], ...(allowMultiple ? (['multiSelections'] as const) : [])];
    const paths = await choosePaths(window, type === 'directory' ? 'Select Directory' : 'Select File', properties);
    if (paths.length === 0) return null;
    return allowMultiple ? paths : paths[0]!;
  });
  onAsk('file:read', (_window, filePath) => fs.readFile(filePath, 'utf-8'));
  onAsk('file:read-base64', (_window, filePath) => fs.readFile(filePath, 'base64'));

  onAsk('shell:open-external', (_window, url) => openExternalUrl(url));
  onAsk('shell:open-terminal-link', (window, url) => openTerminalLink(url, window));
  onAsk('shell:show-item-in-folder', (_window, filePath) => shell.showItemInFolder(filePath));
  onAsk('shell:open-path', (_window, filePath) => openFilePath(filePath));
  onAsk('shell:trash-item', (_window, filePath) => trashFile(filePath));
  onAsk('clipboard:write-text', (_window, text) => writeClipboardText(text));
  const notify = createNotifier();
  onAsk('notify:show', (_window, title, body, tag) => notify(title, body, tag));
}

type PathProperties = NonNullable<OpenDialogOptions['properties']>;

const PICKER = {
  file: ['openFile'],
  directory: ['openDirectory'],
  // Either is macOS's to offer: on Windows and Linux this chooses directories
  both: ['openFile', 'openDirectory'],
} as const satisfies Record<string, readonly PathProperties[number][]>;

/** What the person chooses in a dialog over `window`, which is nothing when they cancel, or when it isn't on screen */
async function choosePaths(window: BrowserWindow, title: string, properties: PathProperties): Promise<string[]> {
  if (!window.isVisible()) return [];
  const { filePaths } = await dialog.showOpenDialog(window, { title, properties, defaultPath: app.getPath('home') });
  return filePaths;
}

/** The heights of the toolbar at a zoom of 1 and of macOS's window buttons, which don't zoom */
const TOOLBAR_HEIGHT = 42;
const BUTTONS_HEIGHT = 12;

/** Keeps macOS's window buttons in the middle of the page's toolbar, which grows with its zoom */
function placeWindowButtons(window: BrowserWindow, zoomFactor: number): void {
  if (process.platform !== 'darwin') return;
  window.setWindowButtonPosition({ x: 10, y: Math.round((TOOLBAR_HEIGHT * zoomFactor - BUTTONS_HEIGHT) / 2) });
}
