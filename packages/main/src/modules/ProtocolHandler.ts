import type { App, BrowserWindow } from 'electron';
import type { AppModule } from '../AppModule.ts';
import type { MainModuleScope } from '../MainModuleScope.ts';

import { getAppEnvironment } from '../app-environment.ts';

interface ProtocolHandlerOptions {
  /** The main window, once its page is listening, opened if there is none */
  openMainWindow(): Promise<BrowserWindow>;
}

/** The link among a launch's arguments, which is how Windows and Linux hand one over */
const isLink = (argument: string) => argument.startsWith(`${getAppEnvironment().urlScheme}://`);

/** Starts the app again as it was started, without the link that did: it has been opened, and would be a second time */
export function relaunchWithoutLink(app: Pick<App, 'relaunch'>): void {
  app.relaunch({ args: process.argv.slice(1).filter((argument) => !isLink(argument)) });
}

/** Hands the main window what a link of the app's own scheme asks for (`apack://<action>?…`) */
class ProtocolHandler implements AppModule {
  readonly #openMainWindow: ProtocolHandlerOptions['openMainWindow'];

  constructor({ openMainWindow }: ProtocolHandlerOptions) {
    this.#openMainWindow = openMainWindow;
  }

  enable({ app }: MainModuleScope): void {
    const { env, urlScheme } = getAppEnvironment();
    if (env !== 'test') app.setAsDefaultProtocolClient(urlScheme);

    // macOS: an event, whether the link launched the app or found it running
    app.on('open-url', (event, url) => {
      event.preventDefault();
      void this.#open(url);
    });

    // Windows and Linux: an argument, of this process when the link launched the app, else of a second one
    const openFrom = (argv: readonly string[]) => {
      const url = argv.find(isLink);
      if (url) void this.#open(url);
    };
    openFrom(process.argv);
    app.on('second-instance', (_event, argv) => openFrom(argv));
  }

  async #open(url: string): Promise<void> {
    try {
      const parsed = new URL(url);
      const action = parsed.hostname;
      const params = Object.fromEntries(parsed.searchParams);

      console.log(`[ProtocolHandler] ${action}`, params);

      const window = await this.#openMainWindow();
      if (!window.isDestroyed()) window.webContents.send('protocol-action', { action, params });
    } catch (e) {
      console.error('[ProtocolHandler] Failed to open URL:', url, e);
    }
  }
}

export function createProtocolHandler(options: ProtocolHandlerOptions) {
  return new ProtocolHandler(options);
}
