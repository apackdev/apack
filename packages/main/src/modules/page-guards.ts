import { session, type App } from 'electron';
import { limitPermissions, type Permission } from '../permissions.ts';
import { browserSession } from './browser/session.ts';
import { openExternalUrl } from './shell-access.ts';

/**
 * What the app's own pages use of what Chromium asks the app about. Everything else is refused, whoever asks: a page
 * holds what models, repositories and web pages wrote, and a pack's frontend beside the app's own.
 */
const ALLOWED: ReadonlySet<Permission> = new Set<Permission>([
  // Every copy button, and copying a picture
  'clipboard-sanitized-write',
  // Paste in a terminal's menu, in the code editor's, and as plain text in a rich-text one
  'clipboard-read',
  // The full-screen button of a video
  'fullscreen',
]);

/**
 * Holds each page of the app's own, a pop-out's as much as the main window's, to what it is for: it goes nowhere else,
 * opens no window, and is refused what the app has no use for. It may load itself again, as Vite's client has it do for an
 * edit it can't put into the page that is there. `origin` is the page's own when a server serves it, and any address there
 * is that page; a page that is a file has none.
 *
 * The in-app browser's tabs are other people's pages, which go where they like under rules of their own (`browser/`).
 *
 * Called before anything makes a window: a page is guarded as it is created.
 *
 * @see https://www.electronjs.org/docs/latest/tutorial/security
 */
export function guardAppPages(app: App, origin?: string): void {
  app.on('web-contents-created', (_event, contents) => {
    if (contents.session === browserSession()) return;

    contents.on('will-navigate', (event) => {
      if (event.url === contents.getURL()) return;
      if (origin !== undefined && URL.parse(event.url)?.origin === origin) return;
      event.preventDefault();
      console.warn(`[page] Kept a page of the app from going to ${URL.parse(event.url)?.origin ?? 'what is not an address'}`);
    });

    // What asks for a window is a link, so it goes to the user's browser under the rule every link follows
    contents.setWindowOpenHandler(({ url }) => {
      void openExternalUrl(url);
      return { action: 'deny' };
    });
  });

  void app.whenReady().then(() => limitPermissions(session.defaultSession, ALLOWED));
}
