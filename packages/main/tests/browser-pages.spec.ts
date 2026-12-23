// The in-app browser's pages as the main process has them, driven as a window drives them: it says which tabs it has,
// which one is up and where that is drawn, and hears what each page says of itself.
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { BrowserPage } from '@apackdev/sdk/fe';
import { installBrowser } from '../src/modules/browser/BrowserManager.ts';
import { openAppWindow } from './app-window.ts';
import { resetElectronStub, session, type WebContentsView } from './electron-stub.ts';

const PLACE = { x: 0, y: 80, width: 800, height: 600 };
const tab = (id: string, url = `https://${id}.example/`, isMuted = false) => ({ id, url, isMuted });

/** A window with the browser in it */
function openWindow() {
  const views: WebContentsView[] = [];
  const opened = openAppWindow({
    contentView: {
      addChildView: (view: WebContentsView) => void views.push(view),
      removeChildView: (view: WebContentsView) => void views.splice(views.indexOf(view), 1),
    },
  });
  const page = Object.assign(opened.page, {
    hasKeyboard: false,
    focus: () => {
      page.hasKeyboard = true;
    },
  });
  return {
    ...opened,
    page,
    views,
    /** The page of a tab, by where it was sent first */
    at: (url: string) => views.find((view) => view.webContents.loaded[0] === url)!.webContents,
    /** Which pages are drawn, by where they were sent first */
    drawn: () => views.filter((view) => view.isVisible).map((view) => view.webContents.loaded[0]),
    /** What the window has heard on a channel, put together for a page */
    heard: (channel: string) => opened.told.filter(([on]) => on === channel).map(([, ...what]) => what),
    said: (id: string) => Object.assign({}, ...opened.told.filter(([, of]) => of === id).map(([, , facts]) => facts)) as BrowserPage,
  };
}

const platform = process.platform;
beforeEach(() => {
  resetElectronStub();
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  installBrowser();
});
afterEach(() => Object.defineProperty(process, 'platform', { value: platform }));

describe('the page of a tab', () => {
  it('opens when the tab first is up with a place to be drawn in', () => {
    const { tell, views, drawn } = openWindow();
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    expect(views, 'the browser is not on the screen').toHaveLength(0);

    tell('browser:set-place', PLACE);
    expect(drawn()).toEqual(['https://a.example/']);
    expect(views[0]!.bounds).toEqual(PLACE);

    tell('browser:set-tabs', [tab('a'), tab('b')], 'b');
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    expect(views, 'neither opened twice').toHaveLength(2);
    expect(drawn()).toEqual(['https://a.example/']);
  });

  it('is not drawn while the window has something over it, and is again after', () => {
    const { tell, drawn } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    tell('browser:set-place', null);
    expect(drawn()).toEqual([]);
    tell('browser:set-place', PLACE);
    expect(drawn()).toEqual(['https://a.example/']);
  });

  it('is none for a tab without an address, until the tab is sent somewhere', () => {
    const { tell, views, at } = openWindow();
    tell('browser:set-tabs', [tab('new', '')], 'new');
    tell('browser:set-place', PLACE);
    expect(views).toHaveLength(0);

    tell('browser:navigate', 'new', 'https://typed.example/');
    expect(at('https://typed.example/').hasKeyboard, 'the person goes on in the page').toBe(true);
    tell('browser:navigate', 'new', 'https://next.example/');
    expect(at('https://typed.example/').loaded).toEqual(['https://typed.example/', 'https://next.example/']);
  });

  it('goes its own way: where its tab stood last does not send it back', () => {
    const { tell, at } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    tell('browser:set-tabs', [tab('a', 'https://a.example/next')], 'a');
    expect(at('https://a.example/').loaded).toEqual(['https://a.example/']);
  });

  it('is as loud as its tab is', () => {
    const { tell, at } = openWindow();
    tell('browser:set-tabs', [tab('a', 'https://a.example/', true)], 'a');
    tell('browser:set-place', PLACE);
    expect(at('https://a.example/').isMuted).toBe(true);
    tell('browser:set-tabs', [tab('a')], 'a');
    expect(at('https://a.example/').isMuted).toBe(false);
  });

  it('closes with the tab, and is not heard of again', () => {
    const { tell, at, views, told } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    const page = at('https://a.example/');
    tell('browser:set-tabs', [], null);
    expect([page.isClosed, views.length]).toEqual([true, 0]);
    page.emit('page-title-updated', {}, 'Goodbye');
    expect(told).toEqual([]);
  });

  it('that closes itself is said to be gone, for its tab to go too', () => {
    const { tell, at, heard } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    at('https://a.example/').close();
    expect(heard('browser:close')).toEqual([['a']]);
    // The window has yet to say that the tab is gone
    expect(() => tell('browser:control', 'a', 'reload')).not.toThrow();
  });
});

describe('each window', () => {
  it('has pages of its own, and hears of no others', () => {
    const [main, popout] = [openWindow(), openWindow()];
    for (const window of [main, popout]) {
      window.tell('browser:set-tabs', [tab('a')], 'a');
      window.tell('browser:set-place', PLACE);
    }
    popout.at('https://a.example/').emit('page-title-updated', {}, 'Only here');
    popout.tell('browser:control', 'a', 'reload');

    expect([main.views.length, popout.views.length]).toEqual([1, 1]);
    expect([main.told, popout.said('a').title]).toEqual([[], 'Only here']);
    expect(main.at('https://a.example/').done).toEqual([]);
  });

  it('takes its pages with it when it closes, and one opened after has its own', () => {
    const [main, popout] = [openWindow(), openWindow()];
    for (const window of [main, popout]) {
      window.tell('browser:set-tabs', [tab('a')], 'a');
      window.tell('browser:set-place', PLACE);
    }
    const [closed, stays] = [main.at('https://a.example/'), popout.at('https://a.example/')];
    main.close();
    expect([closed.isClosed, stays.isClosed]).toEqual([true, false]);

    const reopened = openWindow();
    reopened.tell('browser:set-tabs', [tab('a')], 'a');
    reopened.tell('browser:set-place', PLACE);
    expect(reopened.drawn()).toEqual(['https://a.example/']);
  });

  it('that loads anew has its pages out of the way, and is told what they said', async () => {
    const { tell, ask, page, at, drawn } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    at('https://a.example/').emit('page-title-updated', {}, 'Said before');

    page.emit('did-navigate');
    expect(drawn()).toEqual([]);
    expect((await ask('browser:get-state')).pages.a).toMatchObject({ title: 'Said before' });
  });
});

describe('what a page says of itself', () => {
  const opened = () => {
    const window = openWindow();
    window.tell('browser:set-tabs', [tab('a')], 'a');
    window.tell('browser:set-place', PLACE);
    return { ...window, site: window.at('https://a.example/') };
  };

  it('is told as it changes, and not again when it has not', () => {
    const { site, said, told, heard } = opened();
    site.emit('did-start-loading');
    site.emit('did-navigate', {}, 'https://a.example/');
    site.emit('page-title-updated', {}, 'A');
    site.emit('page-favicon-updated', {}, ['https://a.example/icon.png', 'https://a.example/large.png']);
    site.emit('audio-state-changed', { audible: true });
    site.emit('did-stop-loading');
    expect(said('a')).toEqual({
      url: 'https://a.example/',
      title: 'A',
      icon: 'https://a.example/icon.png',
      isAudible: true,
      isLoading: false,
    });

    const soFar = told.length;
    site.emit('page-title-updated', {}, 'A');
    site.emit('page-favicon-updated', {}, []);
    expect(heard('browser:page')).toHaveLength(soFar);
  });

  it('is of the page alone, not of a frame in it, whose address is no place it went to', () => {
    const { site, said } = opened();
    site.emit('did-navigate-in-page', {}, 'https://a.example/#part', true);
    site.emit('did-navigate-in-page', {}, 'https://ad.example/#part', false);
    site.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://ad.example/', false);
    expect(said('a')).toEqual({ url: 'https://a.example/#part' });
  });

  it('starts over with the next page, but for the icon of a site it stays on', () => {
    const { site, said, tell } = opened();
    site.emit('did-navigate', {}, 'https://a.example/');
    site.emit('page-title-updated', {}, 'A');
    site.emit('page-favicon-updated', {}, ['icon']);
    tell('browser:find', 'a', 'words');
    site.emit('found-in-page', {}, { activeMatchOrdinal: 1, matches: 4 });
    expect(said('a').found).toEqual({ at: 1, of: 4 });

    site.emit('did-navigate', {}, 'https://a.example/next');
    expect(said('a')).toMatchObject({ title: '', icon: 'icon', found: null });
    site.emit('did-navigate', {}, 'https://b.example/');
    expect(said('a')).toMatchObject({ icon: '' });
  });

  it('keeps its title as it is loaded again, which is said only when it is another', () => {
    const { site, said } = opened();
    site.emit('did-navigate', {}, 'https://a.example/');
    site.emit('page-title-updated', {}, 'A');
    site.emit('did-navigate-in-page', {}, 'https://a.example/#part', true);
    site.emit('did-navigate', {}, 'https://a.example/#part');
    expect(said('a').title).toBe('A');
  });

  it('has the icon that was said last when it says none itself, for the same one is not said again', () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const { site, said } = opened();
    /** Goes to `url`, which says `icon` a moment after it has loaded if that is another than the last */
    const load = (url: string, icon?: string) => {
      site.emit('did-navigate', {}, url);
      site.emit('did-stop-loading');
      vi.advanceTimersByTime(20);
      const before = said('a').icon ?? '';
      if (icon) site.emit('page-favicon-updated', {}, [icon]);
      vi.advanceTimersByTime(1_000);
      return [before, said('a').icon];
    };
    expect(load('https://a.example/', 'a')).toEqual(['', 'a']);
    expect(load('https://b.example/', 'b'), 'never the icon of the site before').toEqual(['', 'b']);
    expect(load('https://shares-it.example/')).toEqual(['', 'b']);

    site.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', 'https://gone.example/', true);
    site.emit('did-stop-loading');
    vi.advanceTimersByTime(1_000);
    expect(said('a').icon, 'what Chromium draws of the problem is no page of a site').toBe('');
    expect(load('https://b.example/'), 'back from there').toEqual(['', 'b']);
    expect(load('about:blank')).toEqual(['', '']);

    load('https://b.example/');
    // It loaded something more meanwhile, and stopped again
    site.emit('did-stop-loading');
    site.emit('did-stop-loading');
    site.emit('did-navigate', {}, 'https://a.example/');
    vi.advanceTimersByTime(1_000);
    expect(said('a').icon, 'gone on before it was sure').toBe('');
  });

  it('is why it can’t be drawn when its address can’t be reached, until it can', () => {
    const { site, said, drawn } = opened();
    // Another load took its place
    site.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'https://a.example/', true);
    expect(drawn()).toHaveLength(1);

    site.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', 'https://gone.example/', true);
    expect(said('a')).toMatchObject({ url: 'https://gone.example/', problem: 'ERR_INTERNET_DISCONNECTED' });
    expect(drawn(), 'what the window says of it would be under the page').toEqual([]);

    site.emit('did-navigate', {}, 'https://gone.example/');
    expect(said('a').problem).toBeNull();
    expect(drawn()).toHaveLength(1);

    site.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(said('a').problem).not.toBeNull();
    expect(drawn()).toEqual([]);
  });
});

describe('a page that has the keyboard', () => {
  /** Presses a key over a page; whether that kept it from the page */
  const press = (site: ReturnType<ReturnType<typeof openWindow>['at']>, key: string, pressed: object = { meta: true }) => {
    const event = { preventDefault: vi.fn() };
    const released = { meta: false, control: false, alt: false, shift: false, isAutoRepeat: false, isComposing: false };
    site.emit('before-input-event', event, { type: 'keyDown', key, code: `Key${key.toUpperCase()}`, ...released, ...pressed });
    return event.preventDefault.mock.calls.length > 0;
  };

  it('leaves to the window what is the browser’s to do, and keeps the rest', () => {
    const { tell, at, heard } = openWindow();
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    const site = at('https://a.example/');
    const send = (key: string, pressed?: object) => press(site, key, pressed);

    expect(['t', 'W', '=', '0'].map((key) => send(key))).toEqual([true, true, true, true]);
    expect(send('c'), 'copying is the page’s').toBe(false);
    expect(send('t', {}), 'and so is typing').toBe(false);
    expect(send('w', { control: true }), 'and what only a Mac’s other key goes with').toBe(false);
    expect(send('R', { meta: true, shift: true }), 'and what a letter does with Shift').toBe(false);
    expect(send('+', { meta: true, shift: true }), 'a plus is typed with it').toBe(true);
    expect(send('t', { meta: true, type: 'keyUp' })).toBe(false);
    Object.defineProperty(process, 'platform', { value: 'linux' });
    expect(send('w', { control: true })).toBe(true);
    // Pinching and the wheel ask for what the keys do
    site.emit('zoom-changed', {}, 'in');
    site.emit('zoom-changed', {}, 'out');

    expect(heard('browser:key')).toEqual([['t'], ['w'], ['='], ['0'], ['+'], ['w'], ['+'], ['-']]);
  });

  it('leaves the window its shortcuts too, each by its name, and says whether its keys are held', () => {
    const { tell, at, heard } = openWindow();
    tell('browser:set-shortcuts', ['cmd+k', 'cmd+shift+t', 'cmd+w']);
    tell('browser:set-tabs', [tab('a')], 'a');
    tell('browser:set-place', PLACE);
    const site = at('https://a.example/');
    expect([
      press(site, 'k'),
      press(site, 'k', { meta: true, isAutoRepeat: true }),
      press(site, 'T', { meta: true, shift: true }),
      press(site, 'w'),
      press(site, 'j'),
      press(site, 'k', { control: true }),
      press(site, 'k', { meta: true, type: 'keyUp' }),
    ]).toEqual([true, true, true, true, false, false, false]);
    expect(heard('browser:shortcut')).toEqual([
      ['cmd+k', false],
      ['cmd+k', true],
      ['cmd+shift+t', false],
    ]);
    // One that is on the browser's own list as well stays the browser's
    expect(heard('browser:key')).toEqual([['w']]);

    tell('browser:set-shortcuts', []);
    expect(press(site, 'k')).toBe(false);
  });

  it('has it again after what a shortcut opened over it, once it is drawn', () => {
    const { tell, at, page } = openWindow();
    tell('browser:set-shortcuts', ['cmd+k']);
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    tell('browser:set-place', PLACE);
    const site = at('https://a.example/');
    site.focus();
    press(site, 'k');
    tell('browser:set-place', null);
    expect([site.hasKeyboard, page.hasKeyboard]).toEqual([false, true]);

    tell('browser:give-back-keys');
    expect(site.hasKeyboard, 'nobody types into what they cannot see').toBe(false);
    tell('browser:set-place', PLACE);
    expect(site.hasKeyboard).toBe(true);
  });

  it.each<[string, (window: ReturnType<typeof openWindow>) => void]>([
    ['to another surface', ({ tell }) => tell('browser:set-place', null)],
    ['to another tab', ({ tell }) => tell('browser:set-tabs', [tab('a'), tab('b')], 'b')],
    ['into the window', ({ tell }) => tell('browser:focus', null)],
  ])('leaves it where the person went meanwhile: %s', (_where, go) => {
    const window = openWindow();
    const { tell, at } = window;
    tell('browser:set-shortcuts', ['cmd+k']);
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    tell('browser:set-place', PLACE);
    press(at('https://a.example/'), 'k');
    tell('browser:set-place', null);
    tell('browser:give-back-keys');
    go(window);
    tell('browser:set-place', PLACE);
    // Nor has it for coming back to the tab later
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    expect(window.views.map(({ webContents }) => webContents.hasKeyboard)).not.toContain(true);
  });

  it('gives it to the one drawn after it, and to the window when there is none', () => {
    const { tell, at, page } = openWindow();
    tell('browser:set-tabs', [tab('a'), tab('b'), tab('new', '')], 'a');
    tell('browser:set-place', PLACE);
    at('https://a.example/').focus();

    tell('browser:set-tabs', [tab('b'), tab('new', '')], 'b');
    expect([at('https://b.example/').hasKeyboard, page.hasKeyboard]).toEqual([true, false]);

    tell('browser:set-tabs', [tab('b'), tab('new', '')], 'new');
    expect(page.hasKeyboard).toBe(true);
  });

  it('does not take it from the window', () => {
    const { tell, at } = openWindow();
    tell('browser:set-tabs', [tab('a'), tab('b')], 'a');
    tell('browser:set-place', PLACE);
    tell('browser:set-tabs', [tab('b')], 'b');
    expect(at('https://b.example/').hasKeyboard).toBe(false);
  });
});

it('hands a window a page asks for to the app, and only one a link may lead to', () => {
  const { tell, at, heard } = openWindow();
  tell('browser:set-tabs', [tab('a')], 'a');
  tell('browser:set-place', PLACE);
  const { opens } = at('https://a.example/');
  for (const url of ['https://popup.example/', 'about:blank', 'file:///etc/passwd', 'javascript:alert(1)']) {
    expect(opens!({ url })).toEqual({ action: 'deny' });
  }
  expect(heard('browser:open')).toEqual([['https://popup.example/', 'a']]);
});

it('does to a page what the window asks', () => {
  const { tell, at, said } = openWindow();
  tell('browser:set-tabs', [tab('a')], 'a');
  tell('browser:set-place', PLACE);
  const site = at('https://a.example/');
  for (const action of ['back', 'forward', 'reload', 'stop'] as const) tell('browser:control', 'a', action);
  tell('browser:find', 'a', 'word');
  site.emit('found-in-page', {}, { activeMatchOrdinal: 1, matches: 4 });
  tell('browser:find', 'a', 'word', 'next');
  tell('browser:find', 'a', 'word', 'previous');
  site.emit('did-navigate', {}, 'https://a.example/next');
  tell('browser:find', 'a', 'word', 'next');
  tell('browser:find', 'a', '');
  expect(site.done).toEqual([
    ['back'],
    ['forward'],
    ['reload'],
    ['stop'],
    ['find', 'word', { findNext: true, forward: true }],
    ['find', 'word', { findNext: false, forward: true }],
    ['find', 'word', { findNext: false, forward: false }],
    // The next page has nothing to step on from
    ['find', 'word', { findNext: true, forward: true }],
    ['find no more'],
  ]);

  tell('browser:set-zoom', 'a', 1.5);
  expect([site.zoom, said('a').zoom]).toEqual([1.5, 1.5]);
});

it('starts nothing for a window that says which keys are its own', () => {
  openWindow().tell('browser:set-shortcuts', ['cmd+k']);
  expect(session.partitions.size).toBe(0);
});

describe('the session of the pages', () => {
  const sites = () => session.fromPartition('persist:browser');

  it('is one for every window, readied once: a plain browser’s name, and nothing a site may do unasked', () => {
    for (const window of [openWindow(), openWindow()]) {
      window.tell('browser:set-tabs', [tab('a')], 'a');
      window.tell('browser:set-place', PLACE);
    }
    expect(sites().userAgent).toBe('Mozilla/5.0 (Macintosh) Chrome/140.0 Safari/537.36');
    expect(sites().permits('geolocation')).toEqual({ asked: false, checked: false });
    expect(sites().listenerCount('will-download'), 'a download is listed once').toBe(1);
  });

  it('forgets what sites kept and what was fetched from them', async () => {
    await openWindow().ask('browser:clear-data');
    expect(sites().cleared.toSorted()).toEqual([
      'cache',
      'cachestorage',
      'cookies',
      'filesystem',
      'indexdb',
      'localstorage',
      'serviceworkers',
      'shadercache',
    ]);
  });
});

describe('downloads', () => {
  /** A file a page gives. The person is asked where to keep it, which `keep` answers. */
  function download(size = 100) {
    const item = Object.assign(new EventEmitter(), {
      path: '',
      state: 'progressing',
      received: 0,
      getSavePath: () => item.path,
      getState: () => item.state,
      getReceivedBytes: () => item.received,
      getTotalBytes: () => size,
      cancel: () => item.ends('cancelled'),
      keep: (path: string) => {
        item.path = path;
        item.emit('updated');
      },
      receives: (bytes: number) => {
        item.received = bytes;
        item.emit('updated');
      },
      ends: (state: string) => {
        item.state = state;
        item.emit('done');
      },
    });
    session.fromPartition('persist:browser').emit('will-download', {}, item);
    return item;
  }

  it('are listed in every window from when they have a place, as they come along', async () => {
    const [main, popout] = [openWindow(), openWindow()];
    await main.ask('browser:get-state');
    const file = download();
    file.receives(10);
    expect(main.told, 'the person is still asked where it goes').toEqual([]);

    file.keep('/downloads/a.pdf');
    file.receives(60);
    file.ends('completed');
    const listed = main.heard('browser:downloads').map(([[only]]) => only);
    expect(listed.map(({ state, received }) => [state, received])).toEqual([
      ['progressing', 10],
      ['progressing', 60],
      ['completed', 60],
    ]);
    expect(popout.told).toEqual(main.told);
    expect((await popout.ask('browser:get-state')).downloads).toMatchObject([{ path: '/downloads/a.pdf', state: 'completed' }]);
  });

  it('are off the list when they are stopped or taken off it, and never on it when nobody wanted them', async () => {
    const { ask, tell } = openWindow();
    await ask('browser:get-state');
    const list = async () => (await ask('browser:get-state')).downloads.map(({ path }) => path);
    download().ends('cancelled');
    const [one, other] = [download(), download()];
    one.keep('/one');
    other.keep('/other');
    expect(await list(), 'the newest first').toEqual(['/other', '/one']);

    const [{ id: otherId }, { id: oneId }] = (await ask('browser:get-state')).downloads;
    tell('browser:remove-download', otherId);
    expect([other.state, await list()]).toEqual(['cancelled', ['/one']]);
    one.ends('completed');
    tell('browser:remove-download', oneId);
    expect([one.state, await list()]).toEqual(['completed', []]);
  });

  it('are listed up to fifty, the oldest going first and one under way never', async () => {
    const { ask } = openWindow();
    await ask('browser:get-state');
    download().keep('/under-way');
    for (let i = 0; i < 60; i++) {
      const file = download();
      file.keep(`/${i}`);
      file.ends('completed');
    }
    const paths = (await ask('browser:get-state')).downloads.map(({ path }) => path);
    expect([paths.length, paths[0], paths.at(-2), paths.at(-1)]).toEqual([51, '/59', '/10', '/under-way']);
  });
});
