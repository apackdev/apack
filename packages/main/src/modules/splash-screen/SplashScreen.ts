import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { BrowserWindow, type App } from 'electron';
import { windowsAppear } from '../../app-window.ts';

/** How far, and how often, it fades on its way out */
const FADE_STEP = 0.1;
const FADE_EVERY_MS = 20;

/** What stands on the screen from the app's start until its main window does: its mark, its version, and what is wrong */
export class SplashScreen {
  readonly #app: Pick<App, 'on' | 'getVersion'>;
  #window?: BrowserWindow;

  constructor(app: Pick<App, 'on' | 'getVersion'>) {
    this.#app = app;
  }

  /** Puts it on the screen once it is drawn. The person can't close it, which would leave them an app that shows nothing. */
  show(): void {
    const window = (this.#window = new BrowserWindow({
      width: 400,
      height: 400,
      title: 'apack-Splash',
      show: false,
      center: true,
      frame: false,
      transparent: true,
      resizable: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    }));

    let quitting = false;
    this.#app.on('before-quit', () => {
      quitting = true;
    });
    // Not `closable: false`, which keeps the app from quitting too
    window.on('close', (event) => {
      if (!quitting) event.preventDefault();
    });

    window.once('ready-to-show', () => {
      this.#write('version', `v${this.#app.getVersion()}`);
      if (this.#window === window && windowsAppear()) window.show();
    });
    window
      .loadFile(join(import.meta.dirname, 'assets', 'splash.html'))
      .catch((error: unknown) => console.error('[SPLASH] Failed to load:', error));
  }

  updateStatus(message: string): void {
    this.#write('status', message);
  }

  /** Fades it out and takes it away, if it is there */
  async close(): Promise<void> {
    const window = this.#window;
    this.#window = undefined;
    for (let opacity = 1; opacity > 0 && window?.isDestroyed() === false; opacity -= FADE_STEP) {
      window.setOpacity(opacity);
      await wait(FADE_EVERY_MS);
    }
    if (window?.isDestroyed() === false) window.destroy();
  }

  /** Writes `text` in the element of its page with this id */
  #write(id: string, text: string): void {
    const window = this.#window;
    if (!window || window.isDestroyed()) return;
    const script = `document.getElementById(${JSON.stringify(id)}).textContent = ${JSON.stringify(text)}`;
    window.webContents.executeJavaScript(script).catch(() => {
      // It went meanwhile
    });
  }
}
