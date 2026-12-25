// What a page of the app's own may do beyond drawing itself. Every page the app makes is guarded as it is created, so a
// window nobody thought of is held like the main one, and only a tab of the in-app browser is let go where it likes.
import { EventEmitter } from 'node:events';
import type { App } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetElectronStub, session, shell } from './electron-stub.ts';
import { guardAppPages } from '../src/modules/page-guards.ts';

type OpenHandler = (details: { url: string }) => { action: string };

/** A page as Electron announces it, in the session it was made with, and at the address it was loaded from */
class PageStub extends EventEmitter {
  openHandler?: OpenHandler;
  constructor(
    readonly session: object,
    private readonly url: string,
  ) {
    super();
  }
  getURL(): string {
    return this.url;
  }
  setWindowOpenHandler(handler: OpenHandler): void {
    this.openHandler = handler;
  }
  /** Whether the page gets to `url`, when it sets off there itself */
  goesTo(url: string): boolean {
    let kept = false;
    this.emit('will-navigate', { url, preventDefault: () => (kept = true) });
    return !kept;
  }
}

/** A running app, guarded, whose page at `origin` a dev server serves when it has one */
async function guarded(origin?: string): Promise<{ create(session: object, url?: string): PageStub }> {
  const app = Object.assign(new EventEmitter(), { whenReady: () => Promise.resolve() });
  guardAppPages(app as unknown as App, origin);
  await app.whenReady();
  return {
    create(session, url = origin ?? 'file:///app/index.html') {
      const page = new PageStub(session, url);
      app.emit('web-contents-created', {}, page);
      return page;
    },
  };
}

beforeEach(() => {
  resetElectronStub();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("a page of the app's own", () => {
  it.each(['https://example.com/', 'http://127.0.0.1:5173/', 'file:///etc/passwd', 'data:text/html,<p>a page</p>'])(
    'does not leave for %s',
    async (url) => {
      const page = (await guarded()).create(session.defaultSession);
      expect(page.goesTo(url)).toBe(false);
    },
  );

  // An edit of a pack's page that `apack pack dev` serves reaches a built app's window this way
  it('that is a file loads itself again, and no other file', async () => {
    const page = (await guarded()).create(session.defaultSession, 'file:///app/index.html?popout=pack%2Fmemos#top');
    expect(page.goesTo('file:///app/index.html?popout=pack%2Fmemos#top')).toBe(true);
    expect(page.goesTo('file:///app/index.html')).toBe(false);
    expect(page.goesTo('file:///app/other.html?popout=pack%2Fmemos#top')).toBe(false);
  });

  it('loads again from the server it came from, and goes to no other', async () => {
    const page = (await guarded('http://127.0.0.1:5173')).create(session.defaultSession);
    expect(page.goesTo('http://127.0.0.1:5173/?popout=surface')).toBe(true);
    expect(page.goesTo('http://127.0.0.1:5174/')).toBe(false);
    expect(page.goesTo('https://example.com/')).toBe(false);
  });

  it("opens a link in the user's browser and no window of its own", async () => {
    const page = (await guarded()).create(session.defaultSession);
    expect(page.openHandler!({ url: 'https://example.com/' })).toEqual({ action: 'deny' });
    expect(page.openHandler!({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' });
    expect(shell.opened).toEqual(['https://example.com/']);
  });

  it.each(['clipboard-sanitized-write', 'clipboard-read', 'fullscreen'])('may have %s', async (permission) => {
    await guarded();
    expect(session.defaultSession.permits(permission)).toEqual({ asked: true, checked: true });
  });

  // Notifications included, which the main process shows for a page that asks it (`notify-access.ts`)
  it.each([
    'notifications',
    'media',
    'display-capture',
    'geolocation',
    'openExternal',
    'fileSystem',
    'usb',
    'hid',
    'serial',
    'some-permission-added-later',
  ])('is refused %s', async (permission) => {
    await guarded();
    expect(session.defaultSession.permits(permission)).toEqual({ asked: false, checked: false });
  });
});

it('a tab of the in-app browser goes where its site goes, under its own rules', async () => {
  const tab = (await guarded()).create(session.fromPartition('persist:browser'));
  expect(tab.goesTo('https://example.com/')).toBe(true);
  expect(tab.openHandler).toBeUndefined();
});
