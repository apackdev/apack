// What is kept of the pages: the log a person sends when something went wrong, so what matters is that it is there, once,
// at the level it was said, and names the window.
import { EventEmitter } from 'node:events';
import type { App } from 'electron';
import { beforeEach, expect, it, vi } from 'vitest';
import { openAppWindow } from './app-window.ts';
import { resetElectronStub } from './electron-stub.ts';

const log = vi.hoisted(() => ({ entries: [] as unknown[][] }));
vi.mock('../src/modules/api-server/logger.ts', () => ({
  logRenderer: (...entry: unknown[]) => void log.entries.push(entry),
  logRendererFatal: (...entry: unknown[]) => void log.entries.push(['fatal', ...entry]),
}));
const { installRendererLog } = await import('../src/modules/renderer-log.ts');

let app: EventEmitter;
beforeEach(() => {
  resetElectronStub();
  log.entries.length = 0;
  app = new EventEmitter();
  installRendererLog(app as unknown as App);
});
/** A window as the app makes one */
function create(id: number) {
  const opened = openAppWindow({ id });
  app.emit('browser-window-created', {}, opened.window);
  return opened;
}

it('keeps what a page prints, at the level it printed it', () => {
  const { page } = create(7);
  for (const level of ['debug', 'info', 'warning', 'error']) {
    page.emit('console-message', { level, message: 'slow', lineNumber: 3, sourceId: 'main.js' });
  }
  const said = { source: 'webContents.console', windowId: 7, message: 'slow', line: 3, sourceId: 'main.js' };
  expect(log.entries).toEqual([
    ['debug', said],
    ['info', said],
    ['warn', said],
    ['error', said],
  ]);
});

it('keeps what a page writes there itself, an error as fatal unless it says otherwise', async () => {
  const { ask } = create(7);
  await ask('renderer-log:write', { message: 'opened', level: 'info', source: 'shell' });
  await ask('renderer-log:write', { message: 'lost', level: 'error', stack: 'at main.ts' });
  await ask('renderer-log:write', { message: 'tried again', level: 'error', fatal: false });
  expect(log.entries.map(([level, what]) => [level, typeof what === 'string' ? what : (what as { message: string }).message])).toEqual([
    ['info', 'opened'],
    ['fatal', 'lost'],
    ['error', 'tried again'],
  ]);
});

it('keeps a lost process once, however many windows are open', () => {
  create(1);
  create(2);
  const details = { type: 'GPU', reason: 'crashed', exitCode: 5 };
  // Electron says it of the app: no window's page emits it
  app.emit('child-process-gone', {}, details);
  expect(log.entries).toEqual([['fatal', 'child process gone', { source: 'app.child-process-gone', details }]]);
});

it('tells a page that could not be loaded from a part of one', () => {
  const { page } = create(7);
  page.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///index.html', true);
  page.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'file:///frame.html', false);
  expect(log.entries.map(([level]) => level)).toEqual(['fatal', 'warn']);
});
