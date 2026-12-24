// The clipboard of an app under test. The system has one for the whole machine, and it holds what the person at it copied
// last: a test that copied to it would take that from them, and one that pasted would read it.
import type { ElectronApplication } from '@playwright/test';

/** What a window finds of the app's own clipboard, by the names it is exposed under */
interface Exposed {
  _copyToOwn(text: string): Promise<void>;
  _readOwn(): Promise<string>;
}

/** Runs in a window, so it uses nothing from outside itself. A site without a secure connection has no clipboard */
function useOwn(): void {
  const { clipboard } = navigator;
  if (!clipboard) return;
  const { _copyToOwn, _readOwn } = globalThis as unknown as Exposed;
  clipboard.writeText = _copyToOwn;
  clipboard.readText = _readOwn;
  // A picture is copied nowhere
  clipboard.write = async () => {};
  clipboard.read = async () => [];
}

/**
 * Gives `app` a clipboard of its own, for text, which `electron.clipboard` of its main process and `navigator.clipboard`
 * of its windows are from then on. What Chromium copies by itself, the text chosen in a field, still goes to the system's
 */
export async function giveOwnClipboard(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ clipboard }) => {
    let held = '';
    clipboard.readText = async () => held;
    clipboard.writeText = async (text) => {
      held = text;
    };
  });
  const context = app.context();
  await context.exposeFunction('_copyToOwn', (text: string) => app.evaluate(({ clipboard }, copied) => clipboard.writeText(copied), text));
  await context.exposeFunction('_readOwn', () => app.evaluate(({ clipboard }) => clipboard.readText()));
  await context.addInitScript(useOwn);
  // The first window may have loaded by now. One that is about to load its page drops what runs in it: once more then, in
  // the page that it loads
  await Promise.all(app.windows().map((page) => page.evaluate(useOwn).catch(() => page.evaluate(useOwn))));
}
