// Which window is the app's main one, held against what a page and a user can do to it: the page renames its window,
// the user closes it with a popout still open, and a second launch arrives while the first is still starting.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MainModuleScope } from '../src/MainModuleScope.ts';
import type { ApiServer } from '../src/modules/api-server/ApiServer.ts';

interface OpenWindow extends EventEmitter {
  title: string;
  destroyed: boolean;
  webContents: object;
  close(): void;
}

const electron = vi.hoisted(() => {
  const windows: OpenWindow[] = [];
  const listeners = new Map<string, (event: object) => void>();
  return {
    windows,
    listeners,
    /** What was logged as fatal: its summary, and what it says */
    fatal: [] as Array<{ summary: string; detail: unknown }>,
    /** Settles a page's load, after which it says that it listens */
    loaded: () => Promise.resolve(),
    /** Says of the page of `window` what its own preload would: that it has drawn and listens */
    ready: (window: OpenWindow) => listeners.get('renderer:ready')!({ sender: window.webContents }),
  };
});

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class BrowserWindow extends EventEmitter {
    destroyed = false;
    title: string;
    webContents = Object.assign(new EventEmitter(), {
      send: () => {},
      openDevTools: () => {},
      isDestroyed: () => this.destroyed,
      id: 1,
    });
    constructor(options: { title: string }) {
      super();
      this.title = options.title;
      electron.windows.push(this as never);
    }
    static getAllWindows() {
      return electron.windows.filter((window) => !window.destroyed);
    }
    static fromWebContents(contents: object) {
      return electron.windows.find((window) => window.webContents === contents) ?? null;
    }
    async loadFile() {
      await electron.loaded();
      // The page's own title replaces the one the window was made with
      this.title = 'the page’s own title';
      electron.ready(this as never);
    }
    isDestroyed() {
      return this.destroyed;
    }
    isMinimized() {
      return false;
    }
    getTitle() {
      return this.title;
    }
    restore() {}
    show() {}
    focus() {}
    close() {
      this.destroyed = true;
      this.emit('closed');
    }
  }
  const ipcMain = {
    handle: () => {},
    on: (channel: string, listener: (event: object) => void) => void electron.listeners.set(channel, listener),
  };
  return {
    BrowserWindow,
    ipcMain,
    app: { isPackaged: false, getPath: () => '/', getVersion: () => '0.0.0' },
    dialog: {},
    shell: {},
    clipboard: {},
    Notification: class {},
  };
});
vi.mock('electron-context-menu', () => ({ default: () => {} }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => ({ env: 'test' }) }));
vi.mock('../src/modules/api-server/logger.ts', () => ({
  logRenderer: () => {},
  logRendererFatal: (summary: string, detail: unknown) => {
    electron.fatal.push({ summary, detail });
  },
}));

const { createWindowManagerModule } = await import('../src/modules/window-manager/index.ts');

const open = () => electron.windows.filter((window) => !window.destroyed);
let backendReady: () => void;
let app: EventEmitter & { isPackaged: boolean; whenReady(): Promise<void> };
let manager: ReturnType<typeof createWindowManagerModule>;

afterEach(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  vi.stubEnv('APACK_ENV', 'test');
  electron.windows.length = 0;
  electron.listeners.clear();
  electron.fatal.length = 0;
  electron.loaded = () => Promise.resolve();
  const backend = Promise.withResolvers<void>();
  backendReady = backend.resolve;
  app = Object.assign(new EventEmitter(), { isPackaged: false, whenReady: () => Promise.resolve() });
  manager = createWindowManagerModule({
    initConfig: { preload: { path: '/preload.js' }, renderer: { directory: '/' } },
    apiServer: { waitForReady: () => backend.promise, getStatus: () => ({}) } as unknown as ApiServer,
  });
});
const start = () => manager.enable({ app } as unknown as MainModuleScope);

it('brings the main window back on a second launch, whatever its page called it', async () => {
  backendReady();
  await start();
  app.emit('second-instance');
  await manager.restoreOrCreateWindow(true);
  expect(open()).toHaveLength(1);
});

it('opens a main window again when the user closed it and only a popout is left', async () => {
  backendReady();
  await start();
  const [main] = open();
  await manager.createPopoutWindow('pack/notes');
  main.close();

  app.emit('activate');
  await manager.restoreOrCreateWindow(true);

  expect(open()).toHaveLength(2);
  expect(open()).not.toContain(main);
});

it('opens one window for everyone who asks while it is opening', async () => {
  backendReady();
  const page = Promise.withResolvers<void>();
  electron.loaded = () => page.promise;
  const starting = start();
  const asked = manager.openMainWindow();
  page.resolve();
  await starting;
  await asked;
  expect(open()).toHaveLength(1);
});

it('waits for the page of the window it opens, whatever another window’s page says', async () => {
  backendReady();
  await start();
  const [main] = open();
  const page = Promise.withResolvers<void>();
  electron.loaded = () => page.promise;
  const shown = vi.fn();
  const opening = manager.createPopoutWindow('pack/notes').then(shown);

  electron.ready(main);
  await new Promise((resolve) => setImmediate(resolve));
  expect(shown).not.toHaveBeenCalled();

  page.resolve();
  await opening;
  expect(shown).toHaveBeenCalledOnce();
});

it('holds a link that launched the app until the backend is up', async () => {
  const starting = start();
  const asked = manager.openMainWindow();
  await new Promise((resolve) => setImmediate(resolve));
  expect(open()).toHaveLength(0);

  backendReady();
  await starting;
  expect(await asked).toBe(open()[0]);
});

it('logs a lost child process once, however many windows are open', async () => {
  backendReady();
  await start();
  await manager.createPopoutWindow('pack/notes');

  const details = { type: 'GPU', reason: 'crashed', exitCode: 5 };
  // Electron says it of the app: no window's web contents emits it
  app.emit('child-process-gone', {}, details);

  expect(electron.fatal).toEqual([{ summary: 'child process gone', detail: { source: 'app.child-process-gone', details } }]);
});
