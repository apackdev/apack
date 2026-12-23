import { join } from 'node:path';
import { app, BrowserWindow, dialog, type App, type BrowserWindowConstructorOptions } from 'electron';
import contextMenu from 'electron-context-menu';
import { splitRef } from '@apackdev/sdk/ids';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { AppInitConfig } from '../AppInitConfig.ts';
import { loadAppPage } from '../app-page.ts';
import { showWindow, windowsAppear } from '../app-window.ts';
import { onAsk, onTell } from '../ipc.ts';
import type { ApiServer } from './api-server/ApiServer.ts';
import type { SplashScreen } from './splash-screen/SplashScreen.ts';

/** The title is the window's until its page has one, and what is left out is every window's (`#create`) */
const MAIN_WINDOW: BrowserWindowConstructorOptions = {
  title: 'apack',
  ...(import.meta.env.DEV ? { width: 1400, height: 900 } : { width: 1920, height: 1200 }),
  minWidth: 900,
  minHeight: 600,
  titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
  trafficLightPosition: { x: 10, y: 15 },
  backgroundColor: '#171717',
};

const POPOUT: BrowserWindowConstructorOptions = {
  width: 1180,
  height: 820,
  minWidth: 720,
  minHeight: 480,
  titleBarStyle: 'hidden',
  trafficLightPosition: { x: 14, y: 10 },
};

/** Tells a run from source from the installed app, whose windows and place in the dock have the icon of its bundle */
const SOURCE_ICON = join(process.cwd(), 'build', 'resources', 'icon-dev.png');

/** How long a window stays hidden for a page that doesn't say it is ready. It is shown then, whatever it holds. */
const PAGE_READY_MS = 15_000;

/** How long the splash screen stays under the main window, so that nothing shows through as they change places */
const SPLASH_LINGER_MS = 200;

interface WindowManagerArgs extends AppInitConfig {
  /** What a window waits for before it opens */
  apiServer: Pick<ApiServer, 'waitForReady' | 'startupId'>;
  /** What stands on the screen until the main window does */
  splashScreen: Pick<SplashScreen, 'updateStatus' | 'close'>;
}

/** The app's windows: the main one, and the popouts, which show a surface each */
export class WindowManager {
  readonly #args: WindowManagerArgs;
  /** Settles once there is an API for a window to talk to */
  readonly #mayOpen = Promise.withResolvers<void>();
  /**
   * The main window from when it is opened until it closes, which everyone who asks for it meanwhile is given. Held
   * rather than looked up: every property of a window is its page's to change.
   */
  #main?: Promise<BrowserWindow>;
  /** Each popout, by the ref of the surface it shows */
  readonly #popouts = new Map<string, Promise<BrowserWindow>>();
  /** What waits for the page of each window being opened to say that it is ready */
  readonly #ready = new Map<BrowserWindow, () => void>();

  constructor(args: WindowManagerArgs) {
    this.#args = args;
  }

  /** Opens the main window once the API is up, and from then on whenever the person comes back to the app */
  async start(app: App): Promise<void> {
    if (!app.isPackaged) app.dock?.setIcon(SOURCE_ICON);

    onAsk('surface:popout', (_window, ref, title) => this.#popOut(ref, title));
    onTell('renderer:ready', (window) => this.#ready.get(window)?.());

    try {
      await this.#args.apiServer.waitForReady();
      this.#mayOpen.resolve();
      await this.openMainWindow();
    } catch (error) {
      return this.#giveUp(app, error);
    }

    // Launched again, or its dock icon clicked. Before now its window was on its way already. One that can't be opened
    // doesn't end the app, which may have popouts open, and is tried again the next time.
    const comeBack = () =>
      void this.openMainWindow().catch((error: unknown) => sayFailure('The window could not be opened', error, ['OK']));
    app.on('second-instance', comeBack);
    app.on('activate', comeBack);
  }

  /**
   * The main window, in front and with its page listening, opened if it isn't there. A link can launch the app, so
   * whoever asks before the API is up waits for it as the first window does.
   */
  async openMainWindow(): Promise<BrowserWindow> {
    await this.#mayOpen.promise;
    const window = await (this.#main ??= this.#openMain());
    showWindow(window);
    setTimeout(() => void this.#args.splashScreen.close(), SPLASH_LINGER_MS);
    return window;
  }

  #openMain(): Promise<BrowserWindow> {
    const window = this.#create(MAIN_WINDOW);
    window.once('closed', () => {
      this.#main = undefined;
    });
    return this.#load(window);
  }

  /** Shows the surface `ref` in a window of its own, which is the one it is in already if there is one */
  async #popOut(ref: string, title?: string): Promise<void> {
    // A page sent it, and it becomes part of an address
    if (!splitRef(ref)) throw new Error('Invalid surface id');
    let popout = this.#popouts.get(ref);
    if (!popout) this.#popouts.set(ref, (popout = this.#openPopout(ref, title)));
    showWindow(await popout);
  }

  #openPopout(ref: string, title?: string): Promise<BrowserWindow> {
    const window = this.#create({ ...POPOUT, title: `apack-Popout-${ref}` });
    window.once('closed', () => this.#popouts.delete(ref));
    window.webContents.on('before-input-event', (event, { key, meta, control }) => {
      if (key.toLowerCase() !== 'w' || !(process.platform === 'darwin' ? meta : control)) return;
      event.preventDefault();
      window.close();
    });
    return this.#load(window, { popout: 'surface', surfaceId: ref, ...(title ? { title } : {}) });
  }

  /**
   * Makes a window, hidden, for a page of the app: one that runs in Chromium's sandbox and without Node, with the
   * preload as its only way to anything outside it.
   */
  #create(options: BrowserWindowConstructorOptions): BrowserWindow {
    const window = new BrowserWindow({
      show: false,
      center: true,
      ...(app.isPackaged ? {} : { icon: SOURCE_ICON }),
      // The page draws the title bar
      frame: false,
      vibrancy: 'under-window',
      ...options,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        preload: this.#args.preload.path,
        additionalArguments: [`--startup-id=${this.#args.apiServer.startupId}`],
      },
    });
    contextMenu({ window });
    return window;
  }

  /** Loads the app's page into `window`, and answers with it once the page is ready, or the window has been closed */
  async #load(window: BrowserWindow, query?: Record<string, string>): Promise<BrowserWindow> {
    // Listened for from here on, since a page may be ready before its load has finished
    const ready = this.#pageReady(window);
    try {
      await loadAppPage(window, this.#args.renderer, query);
    } catch (error) {
      // A page that began again while it loaded is still on its way: the dev server has one do that when it has had to
      // prepare another package for it
      const beganAgain = (error as { code?: string }).code === 'ERR_ABORTED';
      if (!beganAgain && !window.isDestroyed()) {
        window.destroy();
        throw error;
      }
    }
    await ready;
    return window;
  }

  /** Settles once the page of `window` has drawn and listens, which it says itself, or won't be waited for any longer */
  async #pageReady(window: BrowserWindow): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.#ready.set(window, resolve);
    window.once('closed', resolve);
    const timer = setTimeout(() => {
      console.warn('[MAIN] A page did not say that it is ready, so its window is shown as it is');
      resolve();
    }, PAGE_READY_MS);
    await promise;
    clearTimeout(timer);
    this.#ready.delete(window);
  }

  /** Says why the app can't start, and quits, starting it again if that is what the person chooses */
  async #giveUp(app: App, error: unknown): Promise<void> {
    const failure = 'The app could not start';
    this.#args.splashScreen.updateStatus(failure);
    const chosen = await sayFailure(failure, error, ['Relaunch', 'Quit']);
    if (chosen === 'Relaunch') app.relaunch();
    // Only now: off macOS an app without a window quits, and would take the question with it
    await this.#args.splashScreen.close();
    app.quit();
  }
}

/**
 * Says what went wrong where there is no page to say it on, and answers which of `buttons` the person pressed. In a run
 * whose windows don't appear it is only logged, and nobody pressed any.
 */
async function sayFailure(message: string, error: unknown, buttons: string[]): Promise<string | undefined> {
  console.error(`[MAIN] ${message}:`, error);
  if (!windowsAppear()) return undefined;
  const { response } = await dialog.showMessageBox({ type: 'error', message, detail: errorMessage(error), buttons, defaultId: 0 });
  return buttons[response];
}
