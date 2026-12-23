// The browser in a window: which of its tabs is up, what becomes of what the pages say, and what the main process is
// told. The rows, the commands and the shell are the app's; only the pages are played.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { state, type ShapeOf } from '@apackdev/state';
import { startShell } from '@apackdev/testing/harness';
import { untypedOpenSurface, type BrowserPage } from '@apackdev/sdk/fe';
import { settles } from '@apackdev/sdk/testing';
import { query } from '#generated/ears.ts';
import browserState from '#features/browser/fe/state.ts';
import type { BrowserTabId, BrowserWindow } from '#features/browser/be/types.ts';
import { startBrowser } from '../../../_support/browser.ts';
import { fakePages } from '../../../_support/browser-pages.ts';

const otherSurface = state<{}, never>()({});
const PAGE: BrowserPage = {
  url: '',
  title: '',
  icon: '',
  isLoading: false,
  canGoBack: false,
  canGoForward: false,
  isAudible: false,
  zoom: 1,
  found: null,
  problem: null,
};

let browser: Awaited<ReturnType<typeof startBrowser>>;
let external: string[];
beforeEach(async () => {
  localStorage.clear();
  external = [];
  browser = await startBrowser();
});
afterEach(() => vi.unstubAllGlobals());

/** Opens a window of the app, on a surface other than the browser. One is open at a time. */
async function openWindow(of: BrowserWindow = 'main', before?: Parameters<typeof fakePages>[0]) {
  const pages = fakePages(before);
  vi.stubGlobal('electronAPI', { browser: pages.bridge, shell: { openExternal: async (url: string) => void external.push(url) } });
  const shell = await startShell({ surfaces: { other: { state: otherSurface }, browser: { state: browserState } } });
  const send = (event: Parameters<typeof shell.sendToSurface>[1]) => shell.sendToSurface('browser', event);
  const read = () => shell.readSurface<ShapeOf<typeof browserState>['data']>('browser').data;
  // The shell of a spec says it is a window of one surface
  send({ type: 'SURFACE_STARTED', ownsAppLayout: of === 'main' });
  await settles(() => expect(read()).toMatchObject({ window: of, tabs: expect.anything(), downloads: expect.anything() }));

  return {
    ...pages,
    send,
    read,
    show: () => untypedOpenSurface('default-setup/browser'),
    leave: () => untypedOpenSurface('default-setup/other'),
    shows: () => shell.opened(),
    stop: () => shell.stop(),
    /** The address of the tab that is up */
    up: () => read().tabs?.find(({ id }) => id === read().active)?.url,
    /** Waits for the window to have these tabs, by their addresses */
    has: (urls: string[]) => settles(() => expect(read().tabs?.map(({ url }) => url)).toEqual(urls)),
  };
}

const openTabs = async (window: BrowserWindow, ...urls: string[]) => {
  const ids: BrowserTabId[] = [];
  for (const url of urls) ids.push(await browser.run('open', { window, url }));
  return ids;
};
const visits = () =>
  query('BrowserVisit')
    .orderBy('url')
    .pick(['url', 'title', 'visits', 'typed'])
    .map(({ id: _id, ...visit }) => visit);

it('has an empty tab once it is shown with none, and none in place of the last that is closed', async () => {
  const window = await openWindow();
  await browser.app.settle();
  expect(await browser.strip(), 'another surface is shown').toEqual([]);

  window.show();
  await window.has(['']);
  await settles(() => expect(window.up()).toBe(''));

  await browser.run('close', { ids: [window.read().active!] });
  await window.has([]);
  await browser.app.settle();
  expect(await browser.strip()).toEqual([]);

  window.leave();
  window.show();
  await window.has(['']);
});

it('opens a link in a tab of its own, beside nothing else, wherever in the app it is', async () => {
  const window = await openWindow();
  window.send({ type: 'LINK.OPEN', url: 'https://a.example' });

  await window.has(['https://a.example']);
  await browser.app.settle();
  expect([await browser.strip(), window.up(), window.shows(), external]).toEqual([
    ['https://a.example'],
    'https://a.example',
    'default-setup/browser',
    [],
  ]);
});

it('hands a link to the system’s browser when the last settings say so, and stays where it is', async () => {
  const window = await openWindow();
  window.send({ type: 'FEATURE_SETTINGS_UPDATED', settings: { openLinksInApp: true, showBookmarksBar: true } });
  window.send({ type: 'FEATURE_SETTINGS_UPDATED', settings: { openLinksInApp: false, showBookmarksBar: true } });
  window.send({ type: 'LINK.OPEN', url: 'https://a.example' });

  await browser.app.settle();
  expect([external, await browser.strip(), window.shows()]).toEqual([['https://a.example'], [], 'default-setup/other']);
});

it('has the tab up that was up when the window was last open', async () => {
  const [, second] = await openTabs('main', 'https://a.example', 'https://b.example', 'https://c.example');
  const first = await openWindow();
  first.show();
  first.send({ type: 'SELECT', id: second });
  await settles(() => expect(first.up()).toBe('https://b.example'));
  first.stop();

  const again = await openWindow();
  expect(again.up()).toBe('https://b.example');
});

it('says which tabs it has and which is up as either changes', async () => {
  const [a, b] = await openTabs('main', 'https://a.example', 'https://b.example');
  await browser.run('mute', { id: b, isMuted: true });
  const window = await openWindow();
  const tabs = [
    { id: a, url: 'https://a.example', isMuted: false },
    { id: b, url: 'https://b.example', isMuted: true },
  ];
  await settles(() => expect(window.last('setTabs')).toEqual([tabs, a]));

  window.send({ type: 'SELECT', id: b });
  await settles(() => expect(window.last('setTabs')).toEqual([tabs, b]));

  await browser.run('close', { ids: [b] });
  await settles(() => expect(window.last('setTabs')).toEqual([[tabs[0]], a]));
});

it('writes to a tab what its page says, and has the pages of open tabs only', async () => {
  const [a, b] = await openTabs('main', 'https://a.example', 'https://b.example');
  const window = await openWindow();

  window.say(a, { url: 'https://a.example/', isLoading: true });
  window.say(a, { title: 'A', icon: 'https://a.example/icon.png' });
  window.say(a, { isLoading: false, canGoBack: true });
  await settles(async () => {
    const { tabs } = await browser.read('tabs', { window: 'main' });
    expect(tabs[0]).toMatchObject({ url: 'https://a.example/', title: 'A', icon: 'https://a.example/icon.png' });
  });
  expect(window.read().pages[a]).toEqual({
    url: 'https://a.example/',
    title: 'A',
    icon: 'https://a.example/icon.png',
    isLoading: false,
    canGoBack: true,
  });

  window.say(b, { isAudible: true });
  await browser.run('close', { ids: [a] });
  await window.has(['https://b.example']);
  expect(window.read().pages).toEqual({ [b]: { isAudible: true } });
});

it('counts a page as visited when it is there, as typed when its address was', async () => {
  const [tab] = await openTabs('main', '');
  const window = await openWindow();
  const go = (url: string, isTyped: boolean) => {
    window.send({ type: 'GO', url, isTyped });
    window.say(tab, { isLoading: true });
  };

  go('https://typed.example', true);
  expect(window.last('navigate')).toEqual([tab, 'https://typed.example']);
  expect(window.read().going, 'its address stands for the page’s until there is one').toMatchObject({ url: 'https://typed.example' });
  // Where a site sends it on to is where it was typed for
  window.say(tab, { url: 'https://typed.example/home' });
  expect(window.read().going).toBeUndefined();
  window.say(tab, { isLoading: false, title: 'Home' });

  window.say(tab, { url: 'https://linked.example' });
  go('https://bookmarked.example', false);
  window.say(tab, { url: 'https://bookmarked.example' });

  await settles(() =>
    expect(visits()).toEqual([
      { url: 'https://bookmarked.example', title: '', visits: 1, typed: 0 },
      { url: 'https://linked.example', title: '', visits: 1, typed: 0 },
      { url: 'https://typed.example/home', title: 'Home', visits: 1, typed: 1 },
    ]),
  );
});

it('counts a page that can’t be drawn as visited only once it can', async () => {
  const [tab] = await openTabs('main', '');
  const window = await openWindow();
  window.say(tab, { url: 'https://a.example', problem: 'ERR_INTERNET_DISCONNECTED' });
  window.say(tab, { isLoading: false });
  await settles(async () => expect(await browser.strip()).toEqual(['https://a.example']));
  expect(visits()).toEqual([]);

  window.say(tab, { problem: null });
  await settles(() => expect(visits()).toEqual([{ url: 'https://a.example', title: '', visits: 1, typed: 0 }]));
});

it('forgets where a page was sent when that turns out to be no page', async () => {
  const [tab] = await openTabs('main', 'https://a.example');
  const window = await openWindow();
  window.send({ type: 'GO', url: 'https://a.example/file.zip', isTyped: true });
  window.say(tab, { isLoading: true });
  expect(window.read().going).toBeDefined();
  window.say(tab, { isLoading: false });
  expect(window.read().going).toBeUndefined();
});

it('opens a tab for an address when none is open', async () => {
  const window = await openWindow();
  window.send({ type: 'GO', url: 'https://a.example', isTyped: false });
  await window.has(['https://a.example']);
  await settles(() => expect(window.up()).toBe('https://a.example'));
});

it('shows a page that was found in the tab that has it, and else in one of its own', async () => {
  await openTabs('main', 'https://a.example/', 'https://b.example/');
  const window = await openWindow();
  window.send({ type: 'SHOW', url: 'https://www.b.example' });
  expect(window.up()).toBe('https://b.example/');

  window.send({ type: 'SHOW', url: 'https://c.example/' });
  await window.has(['https://a.example/', 'https://b.example/', 'https://c.example/']);
  expect(window.up()).toBe('https://c.example/');
});

it('opens a tab a page asks for beside that page’s, and closes that of one that closes itself', async () => {
  const [a] = await openTabs('main', 'https://a.example', 'https://b.example');
  const window = await openWindow();

  window.open('https://asked.example', a);
  await window.has(['https://a.example', 'https://asked.example', 'https://b.example']);
  await settles(() => expect(window.up()).toBe('https://asked.example'));

  window.close(window.read().active!);
  await window.has(['https://a.example', 'https://b.example']);
  expect(window.up()).toBe('https://b.example');
});

it('is told what its pages said while it wasn’t listening, and goes by what it heard since', async () => {
  const [tab] = await openTabs('main', 'https://a.example');
  const pages = { [tab]: { ...PAGE, url: 'https://a.example/next', title: 'Next', isLoading: true } };
  const download = { id: 1, path: '/tmp/a.zip', state: 'completed' as const, received: 1, total: 1 };
  const window = await openWindow('main', { pages, downloads: [download] });

  expect(window.read()).toMatchObject({ pages, downloads: [download] });
  await settles(async () =>
    expect((await browser.read('tabs', { window: 'main' })).tabs).toMatchObject([{ url: 'https://a.example/next', title: 'Next' }]),
  );
  window.download([]);
  expect(window.read().downloads).toEqual([]);
  window.stop();

  const again = await openWindow('main', async ({ last, say }) => {
    await settles(() => expect(last('setTabs')?.[1]).toBe(tab));
    say(tab, { isLoading: false });
    return { pages };
  });
  expect(again.read().pages[tab]).toEqual({ ...pages[tab], isLoading: false });
});

it('shows in a window of its own the page the main window has up, and only as that window opens', async () => {
  await openTabs('main', 'https://a.example', 'https://b.example');
  const main = await openWindow();
  main.show();
  main.send({ type: 'SELECT', id: main.read().tabs![1].id });
  await settles(() => expect(main.up()).toBe('https://b.example'));
  main.stop();

  const popout = await openWindow('popout');
  popout.show();
  await popout.has(['https://b.example']);
  const [page] = popout.read().tabs!;
  await openTabs('popout', 'https://c.example');
  await popout.has(['https://b.example', 'https://c.example']);
  popout.stop();

  // One that has the page already doesn't get it twice
  const second = await openWindow('popout');
  second.show();
  await settles(() => expect(second.up()).toBe('https://b.example'));
  second.send({ type: 'SELECT', id: second.read().tabs![1].id });
  await settles(() => expect(second.up()).toBe('https://c.example'));
  second.stop();

  // The connection was lost, and the window with its pages is still there
  const reconnected = await openWindow('popout', { pages: { [page.id]: { ...PAGE, url: 'https://b.example' } } });
  reconnected.show();
  await browser.app.settle();
  expect([reconnected.up(), await browser.strip('popout'), await browser.strip('main')]).toEqual([
    'https://c.example',
    ['https://b.example', 'https://c.example'],
    ['https://a.example', 'https://b.example'],
  ]);
});
