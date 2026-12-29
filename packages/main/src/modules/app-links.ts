import type { App, BrowserWindow } from 'electron';
import { getAppEnvironment } from '../app-environment.ts';
import { tellWindow } from '../ipc.ts';

/** The link among a launch's arguments, which is how Windows and Linux hand one over */
const isLink = (argument: string) => argument.startsWith(`${getAppEnvironment().urlScheme}://`);

/** What this process was started with, without the link that did: it has been opened, and would be a second time */
export const argumentsWithoutLink = (): string[] => process.argv.slice(1).filter((argument) => !isLink(argument));

/** Starts the app again as it was started */
export function relaunchWithoutLink(app: Pick<App, 'relaunch'>): void {
  app.relaunch({ args: argumentsWithoutLink() });
}

/**
 * Hands the main window what a link of the app's own scheme asks for (`apack://<action>?…`). `openMainWindow` answers
 * with that window once its page is listening, opening it if there is none.
 */
export function openAppLinks(app: App, openMainWindow: () => Promise<BrowserWindow>): void {
  const { env, urlScheme } = getAppEnvironment();
  if (env !== 'test') app.setAsDefaultProtocolClient(urlScheme);

  const open = async (link: string) => {
    try {
      const { hostname: action, searchParams } = new URL(link);
      const params = Object.fromEntries(searchParams);
      console.log(`[links] ${action}`, params);
      tellWindow(await openMainWindow(), 'protocol-action', { action, params });
    } catch (error) {
      console.error('[links] Failed to open', link, error);
    }
  };

  // macOS: an event, whether the link launched the app or found it running
  app.on('open-url', (event, link) => {
    event.preventDefault();
    void open(link);
  });

  // Windows and Linux: an argument, of this process when the link launched the app, else of a second one
  const openFrom = (argv: readonly string[]) => {
    const link = argv.find(isLink);
    if (link) void open(link);
  };
  openFrom(process.argv);
  app.on('second-instance', (_event, argv) => openFrom(argv));
}
