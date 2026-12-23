// Which windows the app has, held against what pages and people do to them: a page renames its window or never says that
// it is ready, a person closes one while it opens, and a second launch arrives while the first is still starting.
import { EventEmitter } from 'node:events';
import type { App } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface TestWindow extends EventEmitter {
  title: string;
  options: { webPreferences: { additionalArguments: string[] } };
  destroyed: boolean;
  shown: number;
  loaded: { query: Record<string, string> };
  webContents: EventEmitter & { mainFrame: object };
  close(): void;
}

const electron = vi.hoisted(() => ({
  windows: [] as TestWindow[],
  handlers: new Map<string, (event: object, ...what: unknown[]) => unknown>(),
  /** Settles the load of a window's page */
  load: async (_window: TestWindow): Promise<void> => {},
  /** Whether a page says that it is ready once it has loaded */
  says: true,
  /** What the person is asked, and which button they press */
  asked: [] as { detail: string; buttons: string[] }[],
  answer: 0,
}));

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  class BrowserWindow extends EventEmitter {
    destroyed = false;
    shown = 0;
    title: string;
    loaded?: object;
    webContents = Object.assign(new EventEmitter(), { mainFrame: {}, isDestroyed: () => this.destroyed, send: () => {} });
    constructor(readonly options: { title: string }) {
      super();
      this.title = options.title;
      electron.windows.push(this as never);
    }
    static fromWebContents(contents: object) {
      return electron.windows.find((window) => window.webContents === contents) ?? null;
    }
    async loadFile(_file: string, options: object) {
      this.loaded = options;
      await electron.load(this as never);
      // The page's own title replaces the one the window was made with
      this.title = 'the page’s own title';
      if (electron.says) ready(this as never);
    }
    isDestroyed() {
      return this.destroyed;
    }
    isMinimized() {
      return false;
    }
    show() {
      this.shown++;
    }
    focus() {}
    close() {
      this.destroy();
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('closed');
    }
  }
  const handle = (channel: string, listener: (event: object) => unknown) => void electron.handlers.set(channel, listener);
  return {
    BrowserWindow,
    ipcMain: { handle, on: handle },
    app: { isPackaged: false, getPath: () => '/', getVersion: () => '0.0.0' },
    dialog: {
      showMessageBox: async (question: { detail: string; buttons: string[] }) => {
        electron.asked.push(question);
        return { response: electron.answer };
      },
    },
  };
});
vi.mock('electron-context-menu', () => ({ default: () => {} }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => ({ env: 'test' }) }));

const { WindowManager } = await import('../src/modules/WindowManager.ts');

/** What the page of `window` sends */
const from = (window: TestWindow) => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame });
const ready = (window: TestWindow) => electron.handlers.get('renderer:ready')!(from(window));
const popOut = async (ref: string, title?: string) => {
  await electron.handlers.get('surface:popout')!(from(open()[0]!), ref, title);
};

const open = () => electron.windows.filter((window) => !window.destroyed);
const turn = () => new Promise((resolve) => setImmediate(resolve));
let api: PromiseWithResolvers<void>;
let app: EventEmitter & { isPackaged: boolean; relaunch: () => void; quit: () => void };
let splashScreen: { updateStatus: (message: string) => void; close: () => Promise<void> };
let manager: InstanceType<typeof WindowManager>;

beforeEach(() => {
  vi.stubEnv('PLAYWRIGHT_TEST', '');
  Object.assign(electron, { load: async () => {}, says: true, answer: 0 });
  electron.windows.length = 0;
  electron.asked.length = 0;
  electron.handlers.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  api = Promise.withResolvers();
  app = Object.assign(new EventEmitter(), { isPackaged: false, relaunch: vi.fn(), quit: vi.fn() });
  splashScreen = { updateStatus: vi.fn(), close: vi.fn(async () => {}) };
  manager = new WindowManager({
    preload: { path: '/preload.cjs' },
    renderer: { directory: '/' },
    apiServer: { waitForReady: () => api.promise, startupId: '1234' },
    splashScreen,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const start = () => manager.start(app as unknown as App);
/** An app whose main window is open */
async function started(): Promise<TestWindow> {
  api.resolve();
  await start();
  return open()[0]!;
}

describe('the main window', () => {
  it('waits for the API, and so does a link that launched the app', async () => {
    const starting = start();
    const asked = manager.openMainWindow();
    await turn();
    expect(open()).toHaveLength(0);

    api.resolve();
    await starting;
    expect(open()).toHaveLength(1);
    expect(await asked).toBe(open()[0]);
  });

  it('comes back to the front on a second launch, whatever its page called it', async () => {
    const main = await started();
    const before = main.shown;
    app.emit('second-instance');
    await turn();
    expect(open()).toEqual([main]);
    expect(main.shown).toBeGreaterThan(before);
  });

  it('opens again when it was closed and only a popout is left', async () => {
    const main = await started();
    await popOut('pack/notes');
    main.close();
    app.emit('activate');
    await turn();
    expect(open()).toHaveLength(2);
    expect(open()).not.toContain(main);
  });

  it('is one for everyone who asks while it opens', async () => {
    api.resolve();
    const page = Promise.withResolvers<void>();
    electron.load = () => page.promise;
    const starting = start();
    app.emit('activate');
    await turn();
    page.resolve();
    await starting;
    expect(open()).toHaveLength(1);
  });

  it('may be closed while it opens, which is no failure', async () => {
    api.resolve();
    electron.load = async (window) => {
      await turn();
      window.close();
      throw new Error('ERR_FAILED (-2) loading the page');
    };
    await start();
    expect(open()).toHaveLength(0);

    electron.load = async () => {};
    expect(await manager.openMainWindow()).toBe(open()[0]);
  });

  it('goes with a page that can’t be loaded, and is tried again when it is next asked for', async () => {
    api.resolve();
    electron.load = () => Promise.reject(new Error('ERR_FILE_NOT_FOUND'));
    await expect(start()).rejects.toThrow('ERR_FILE_NOT_FOUND');
    expect(open()).toHaveLength(0);

    electron.load = async () => {};
    await manager.openMainWindow();
    expect(open()).toHaveLength(1);
  });

  it('waits for a page that began again while it loaded, which the dev server has one do', async () => {
    api.resolve();
    electron.says = false;
    electron.load = () => Promise.reject(Object.assign(new Error('ERR_ABORTED (-3) loading the page'), { code: 'ERR_ABORTED' }));
    const starting = start();
    await turn();
    const [main] = open();
    expect(main!.shown).toBe(0);
    ready(main!);
    await starting;
    expect(open()).toEqual([main]);
    expect(main!.shown).toBe(1);
  });

  it('is not shown before its own page is ready, whatever another window’s page says', async () => {
    const main = await started();
    await popOut('pack/notes');
    const [, popout] = open();
    main.close();

    electron.says = false;
    app.emit('activate');
    await turn();
    const again = open().find((window) => window !== popout)!;
    ready(popout!);
    await turn();
    expect(again.shown).toBe(0);
    ready(again);
    await turn();
    expect(again.shown).toBe(1);
  });

  it('is shown in the end when its page never says that it is ready', async () => {
    vi.useFakeTimers();
    electron.says = false;
    api.resolve();
    const starting = start();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(open()[0]!.shown).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);
    await starting;
    expect(open()[0]!.shown).toBe(1);
  });
});

describe('a popout', () => {
  it('is one for each surface, however often it is asked for', async () => {
    await started();
    await Promise.all([popOut('pack/notes', 'Notes'), popOut('pack/notes'), popOut('pack/flows')]);
    await popOut('pack/notes');
    expect(open().map((window) => window.loaded.query)).toEqual([
      {},
      { popout: 'surface', surfaceId: 'pack/notes', title: 'Notes' },
      { popout: 'surface', surfaceId: 'pack/flows' },
    ]);
    expect(open()[1]!.shown).toBe(3);

    open()[1]!.close();
    await popOut('pack/notes');
    expect(open()).toHaveLength(3);
  });

  it('shows a surface, and nothing else a page can name', async () => {
    await started();
    await expect(popOut('../elsewhere?popout=')).rejects.toThrow('Invalid surface id');
    expect(open()).toHaveLength(1);
  });

  it('is closed by the shortcut that closes a window', async () => {
    await started();
    await popOut('pack/notes');
    const popout = open()[1]!;
    const press = (key: string, held: object) =>
      popout.webContents.emit('before-input-event', { preventDefault: () => {} }, { key, ...held });
    press('w', { meta: false, control: false });
    press('x', { meta: true, control: true });
    expect(popout.destroyed).toBe(false);
    press('W', { meta: true, control: true });
    expect(popout.destroyed).toBe(true);
  });
});

it('every window’s page is told which launch it belongs to', async () => {
  await started();
  await popOut('pack/notes');
  expect(open().map((window) => window.options.webPreferences.additionalArguments)).toEqual([['--startup-id=1234'], ['--startup-id=1234']]);
});

it('a test run’s windows stay off the screen unless it asks for them', async () => {
  vi.stubEnv('PLAYWRIGHT_TEST', 'true');
  const main = await started();
  expect(main.shown).toBe(0);
  vi.stubEnv('PLAYWRIGHT_VISIBLE', '1');
  await manager.openMainWindow();
  expect(main.shown).toBe(1);
});

describe('the splash screen', () => {
  it.each<[string, () => Promise<void>]>([
    ['is there', async () => {}],
    ['could not be opened', () => Promise.reject(new Error('ERR_FILE_NOT_FOUND'))],
  ])('goes a moment after the main window %s', async (_what, load) => {
    vi.useFakeTimers();
    electron.load = load;
    api.resolve();
    await start().catch(() => {});
    expect(splashScreen.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(splashScreen.close).toHaveBeenCalled();
  });
});

describe('an API that can’t start', () => {
  it.each([
    ['starts the app again', 0, 1],
    ['only quits', 1, 0],
  ])('is put to the person with its own reason, and %s as they choose', async (_what, answer, relaunches) => {
    electron.answer = answer;
    api.reject(new Error('The database is newer than this app'));
    await start();
    expect(electron.asked).toEqual([
      expect.objectContaining({ detail: 'The database is newer than this app', buttons: ['Relaunch', 'Quit'] }),
    ]);
    expect(splashScreen.updateStatus).toHaveBeenCalledWith(expect.stringContaining('Failed to start API server'));
    expect(splashScreen.close).toHaveBeenCalledOnce();
    expect(app.relaunch).toHaveBeenCalledTimes(relaunches);
    expect(app.quit).toHaveBeenCalledOnce();
    expect(open()).toEqual([]);
  });
});
