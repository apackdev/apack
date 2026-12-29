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
  /** What the menu of a right click was given for each window */
  menus: [] as { window: TestWindow; shouldShowMenu(): boolean }[],
  /** Settles the load of a window's page */
  load: async (_window: TestWindow): Promise<void> => {},
  /** Whether a page says that it is ready once it has loaded */
  says: true,
  /** What the person is asked, and which button they press */
  asked: [] as { detail: string; buttons: string[] }[],
  answer: 0,
  /** When they press it */
  answered: Promise.resolve(),
}));
const environment = vi.hoisted(() => ({ env: 'test', isTour: false }));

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
        await electron.answered;
        return { response: electron.answer };
      },
    },
  };
});
vi.mock('electron-context-menu', () => ({ default: (menu: (typeof electron.menus)[number]) => void electron.menus.push(menu) }));
vi.mock('../src/app-environment.ts', () => ({ getAppEnvironment: () => environment }));

const { WindowManager } = await import('../src/modules/WindowManager.ts');

/** What the page of `window` sends */
const from = (window: TestWindow) => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame });
const ready = (window: TestWindow) => electron.handlers.get('renderer:ready')!(from(window));
const popOut = async (ref: string) => {
  await electron.handlers.get('surface:popout')!(from(open()[0]!), ref);
};

const open = () => electron.windows.filter((window) => !window.destroyed);
const turn = () => new Promise((resolve) => setImmediate(resolve));
let api: PromiseWithResolvers<void>;
let app: EventEmitter & { isPackaged: boolean; relaunch: () => void; quit: () => void };
let splashScreen: { updateStatus: (message: string) => void; close: () => Promise<void> };
let manager: InstanceType<typeof WindowManager>;

beforeEach(() => {
  vi.stubEnv('PLAYWRIGHT_TEST', '');
  environment.isTour = false;
  Object.assign(electron, { load: async () => {}, says: true, answer: 0, answered: Promise.resolve() });
  electron.windows.length = 0;
  electron.menus.length = 0;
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
    await turn();
    const asked = manager.openMainWindow();
    page.resolve();
    await starting;
    expect(open()).toEqual([await asked]);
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

  it.each(['activate', 'second-instance'])(
    'goes with a page that can’t be loaded, which a person who comes back (%s) is told, and is tried again the next time',
    async (comesBack) => {
      const main = await started();
      await popOut('pack/notes');
      main.close();
      const [popout] = open();

      electron.load = () => Promise.reject(new Error('ERR_FILE_NOT_FOUND'));
      app.emit(comesBack);
      await turn();
      expect(electron.asked).toEqual([expect.objectContaining({ detail: 'ERR_FILE_NOT_FOUND', buttons: ['OK'] })]);
      expect(open()).toEqual([popout]);
      expect(app.quit).not.toHaveBeenCalled();

      electron.load = async () => {};
      app.emit(comesBack);
      await turn();
      expect(open()).toHaveLength(2);
    },
  );

  it('waits for a page that was reloaded while it loaded, as the developer tools can', async () => {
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
    await Promise.all([popOut('pack/notes'), popOut('pack/notes'), popOut('pack/flows')]);
    await popOut('pack/notes');
    expect(open().map((window) => window.loaded.query)).toEqual([
      {},
      { popout: 'surface', surfaceId: 'pack/notes' },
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

  it('leaves the key that closes a window to its page, which alone knows whether a surface has a use for it', async () => {
    await started();
    await popOut('pack/notes');
    const popout = open()[1]!;
    const preventDefault = vi.fn();
    popout.webContents.emit('before-input-event', { preventDefault }, { type: 'keyDown', key: 'w', meta: true, control: true });
    expect(preventDefault).not.toHaveBeenCalled();
    expect(popout.destroyed).toBe(false);
  });
});

it('every window’s page is told which launch it belongs to', async () => {
  await started();
  await popOut('pack/notes');
  expect(open().map((window) => window.options.webPreferences.additionalArguments)).toEqual([['--startup-id=1234'], ['--startup-id=1234']]);
});

it('in a tour the main window’s page is told to show the person around, and a popout’s isn’t', async () => {
  environment.isTour = true;
  await started();
  await popOut('pack/notes');
  expect(open().map((window) => window.loaded.query)).toEqual([{ tour: '1' }, { popout: 'surface', surfaceId: 'pack/notes' }]);
});

it('a test run’s windows stay off the screen unless it asks for them, and so does the menu of a right click', async () => {
  vi.stubEnv('PLAYWRIGHT_TEST', 'true');
  const main = await started();
  const menu = electron.menus.find(({ window }) => window === main)!;
  expect(main.shown).toBe(0);
  expect(menu.shouldShowMenu()).toBe(false);
  vi.stubEnv('PLAYWRIGHT_VISIBLE', '1');
  await manager.openMainWindow();
  expect(main.shown).toBe(1);
  expect(menu.shouldShowMenu()).toBe(true);
});

it('an app that a test starts as a person would keeps its windows off the screen too, where it is told to', async () => {
  vi.stubEnv('PLAYWRIGHT_VISIBLE', '');
  expect((await started()).shown).toBe(0);
});

it('the splash screen goes a moment after the main window is there', async () => {
  vi.useFakeTimers();
  api.resolve();
  await start();
  expect(splashScreen.close).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(200);
  expect(splashScreen.close).toHaveBeenCalledOnce();
});

describe.each<[string, string, () => void]>([
  ['whose API can’t start', 'The database is newer than this app', () => api.reject(new Error('The database is newer than this app'))],
  [
    'whose page can’t be loaded',
    'ERR_FILE_NOT_FOUND',
    () => {
      electron.load = () => Promise.reject(new Error('ERR_FILE_NOT_FOUND'));
      api.resolve();
    },
  ],
])('an app %s', (_what, reason, fail) => {
  it.each([
    ['starts again', 0, 1],
    ['only quits', 1, 0],
  ])('says so, with the reason, and %s as the person chooses', async (_then, answer, relaunches) => {
    electron.answer = answer;
    fail();
    const starting = start();
    // Which macOS says of a launch too
    app.emit('activate');
    await starting;
    expect(electron.asked).toEqual([expect.objectContaining({ detail: reason, buttons: ['Restart', 'Quit'] })]);
    expect(app.relaunch).toHaveBeenCalledTimes(relaunches);
    expect(app.quit).toHaveBeenCalledOnce();
    expect(open()).toEqual([]);
  });

  it('keeps its splash screen until the person has answered, since an app without a window quits', async () => {
    vi.useFakeTimers();
    const answered = Promise.withResolvers<void>();
    electron.answered = answered.promise;
    fail();
    const starting = start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(splashScreen.updateStatus).toHaveBeenCalledWith("apack couldn't start");
    expect(splashScreen.close).not.toHaveBeenCalled();
    answered.resolve();
    await starting;
    expect(splashScreen.close).toHaveBeenCalledOnce();
  });

  it.each([
    ['a run whose windows don’t appear', () => vi.stubEnv('PLAYWRIGHT_TEST', 'true')],
    ['a tour, whose opener says it', () => void (environment.isTour = true)],
  ])('asks nobody in %s, and quits', async (_which, begin) => {
    begin();
    fail();
    await start();
    expect(electron.asked).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("couldn't start"), expect.objectContaining({ message: reason }));
    expect(app.relaunch).not.toHaveBeenCalled();
    expect(app.quit).toHaveBeenCalledOnce();
  });
});
