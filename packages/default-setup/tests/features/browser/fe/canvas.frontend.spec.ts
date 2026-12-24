// The browser's screen: where the page is drawn and when it isn't, and what is asked of the page and of the rows
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { state, system } from '@apackdev/state';
import type { BrowserPage, NoticesCorner } from '@apackdev/sdk/fe';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { provide } from '#generated/fe.ts';
import BrowserCanvas from '#features/browser/fe/canvas.vue';
import browserState from '#features/browser/fe/state.ts';
import { tabId, type Bookmark, type Group, type Tab } from '#features/browser/fe/tabs.ts';
import { fakePages } from '../../../_support/browser-pages.ts';
import type { ScreenTask } from '#features/browser/tasks.ts';
import { button, focused, input, mount, press, unmountAll } from '../../../_support/page.ts';

/** What the rows were asked for, by the screen and by its state */
const asked = vi.hoisted(() => [] as { type: string }[]);
vi.mock(import('#generated/events.ts'), async (load) => ({
  ...(await load()),
  ask: (async (_feature: string, type: string, args?: object) => {
    asked.push({ ...args, type });
    return { ok: true, value: undefined };
  }) as never,
}));

/** What the window's notices take of it, which its shell says */
const noticesCorner = await vi.hoisted(async () => (await import('vue')).shallowRef<NoticesCorner>());
vi.mock(import('@apackdev/sdk/fe'), async (load) => ({ ...(await load()), noticesCorner: noticesCorner as never }));

const tab = (id: string, more: Partial<Tab> = {}): Tab => ({
  id: tabId(id),
  url: `https://${id}.example/`,
  title: id.toUpperCase(),
  icon: '',
  isMuted: false,
  ...more,
});
const bookmark = (id: string) => ({ id, url: `https://${id}.example/`, title: `${id} marked`, icon: '' }) as Bookmark;

let pages: ReturnType<typeof fakePages>;
let external: string[];
let sys: ReturnType<typeof system>;
let setRows: (tabs: Tab[], groups?: Group[]) => void;
/** The palette, or its keys, ask the screen to do something */
let askScreen: (task: ScreenTask) => Promise<void>;
/** What is asked once it is up */
const asks = (type: string) => asked.filter((one) => one.type === type);

interface Shown {
  tabs?: Tab[];
  groups?: Group[];
  bookmarks?: Bookmark[];
  settings?: { showBookmarksBar: boolean; openLinksInApp: boolean };
  prompts?: ReturnType<typeof fakePrompts>;
  /** The keys commands have in this window, by the command's id */
  shortcuts?: Record<string, string>;
}

async function show({
  tabs = [tab('a'), tab('b')],
  groups = [],
  bookmarks = [],
  settings,
  prompts = fakePrompts(),
  shortcuts = {},
}: Shown = {}) {
  sys = system({ side: 'window' });
  const windowCommands = Object.entries(shortcuts).map(([id, shortcut]) => ({ key: `default-setup/browser/${id}`, shortcut }));
  sys.start('host/application', state<{ data: { windowCommands: typeof windowCommands } }>()({ data: { windowCommands } }));
  startFeTestRuntime({
    prompts,
    stateSystem: sys,
    client: {
      watchView: ({ view, args }, observer) => {
        const suggestions = [{ url: 'https://a.example/', title: `for ${(args as { typed?: string })?.typed}`, icon: '' }];
        observer({ ok: true, commit: 1, value: view === 'bookmarks' ? bookmarks : suggestions });
        return () => {};
      },
    },
  });
  sys.attach({
    tell: () => {},
    ask: (_to, type, args, _progress, answer) => {
      asked.push({ ...(args as object), type });
      answer({ ok: true, value: 'new' });
      return () => {};
    },
    follow: (_feature, _view, _args, updated) => {
      setRows = (next, among = []) => updated({ ok: true, value: { tabs: next, groups: among } });
      queueMicrotask(() => setRows(tabs, groups));
      return { stop: () => {} };
    },
  });
  const browser = sys.start('default-setup/browser', browserState);
  sys.send(browser, { type: 'SURFACE_STARTED', ownsAppLayout: true });
  sys.send(browser, { type: 'SURFACE_ACTIVATED' });
  if (settings) sys.send(browser, { type: 'FEATURE_SETTINGS_UPDATED', settings });
  askScreen = async (task) => {
    sys.send(browser, { type: 'TASK.DO', task });
    await nextTick();
  };
  await mount(BrowserCanvas, {}, (app) => provide(app, sys));
  await vi.waitFor(() => expect(sys.read(browser)!.data.downloads).toBeDefined());
  await nextTick();
  asked.length = 0;
}
/** A page says something of itself */
async function say(id: string, said: Partial<BrowserPage>) {
  pages.say(id, said);
  await nextTick();
}
/** What is over the screen is gone once it is closed, and what was chosen in a menu is done after that */
async function closed() {
  await vi.waitFor(() => expect(document.querySelectorAll('[role=menu], [role=dialog]').length).toBe(0));
  await nextTick();
}
const menuItem = (name: string) =>
  Array.from(document.querySelectorAll<HTMLElement>('[role^=menuitem]')).find((item) => item.textContent?.trim().startsWith(name))!;
async function choose(name: string) {
  button('More actions').click();
  await nextTick();
  menuItem(name).click();
  await closed();
}

const PLACE = { x: 15, y: 60, width: 300, height: 150 };
beforeEach(() => {
  localStorage.clear();
  external = [];
  pages = fakePages();
  vi.stubGlobal('electronAPI', {
    browser: pages.bridge,
    zoom: { getZoomFactor: () => 1.5 },
    shell: {
      openExternal: async (url: string) => void external.push(url),
      showItemInFolder: async (path: string) => void external.push(path),
    },
  });
  // What jsdom lacks. The ids here need no escaping, and an observer says once that a thing is where it is, or nothing.
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly changed: (entries: []) => void) {}
      observe() {
        this.changed([]);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ x: 10, y: 40, width: 200, height: 100 } as DOMRect);
});
afterEach(() => {
  unmountAll();
  sys.stop();
  stopFeTestRuntime();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the page', () => {
  it('is drawn where the screen has room for it, by the window’s own measure', async () => {
    await show();
    expect(pages.last('setPlace')).toEqual([PLACE]);
    unmountAll();
    expect(pages.last('setPlace'), 'another surface is there now').toEqual([null]);
  });

  it('is out of the way while something is open over it', async () => {
    await show();
    button('More actions').click();
    await nextTick();
    expect(pages.last('setPlace')).toEqual([null]);
    await press('Escape');
    expect(pages.last('setPlace')).toEqual([PLACE]);
  });

  it('ends above the window’s notices while there are any, which would be under it', async () => {
    vi.stubGlobal('innerWidth', 300);
    vi.stubGlobal('innerHeight', 150);
    await show();
    const notices = async (corner: NoticesCorner | undefined) => {
      noticesCorner.value = corner;
      await nextTick();
      return pages.last('setPlace')?.[0];
    };
    expect(await notices({ width: 100, height: 60 }), 'from 40 to 90').toEqual({ ...PLACE, height: 75 });
    expect(await notices({ width: 90, height: 60 }), 'beside it, where it ends at 210').toEqual(PLACE);
    expect(await notices({ width: 100, height: 5 }), 'below it, where it ends at 140').toEqual(PLACE);
    expect(await notices({ width: 100, height: 140 }), 'all of it').toEqual({ ...PLACE, height: 0 });
    expect(await notices(undefined)).toEqual(PLACE);
  });

  it('gives way to an empty tab, whose address is typed next', async () => {
    await show({ tabs: [tab('a'), tab('new', { url: '', title: '' })] });
    expect(focused(), 'a page is up').not.toBe('Address');

    document.querySelectorAll<HTMLElement>('[role=tab]')[1].click();
    await nextTick();
    expect(pages.last('setPlace')).toEqual([null]);
    expect([focused(), pages.last('focus')]).toEqual(['Address', [null]]);
    expect(button('Reload').disabled).toBe(true);
  });

  it('says why it can’t be drawn, and is tried again', async () => {
    await show();
    await say('a', { url: 'https://a.example/', problem: 'ERR_INTERNET_DISCONNECTED' });
    expect(document.body.textContent).toContain('You’re not connected to the internet (ERR_INTERNET_DISCONNECTED).');
    button('Try again').click();
    expect(pages.last('control')).toEqual(['a', 'reload']);
  });

  it('says the keys its buttons have now, which the person may have changed', async () => {
    await show({ shortcuts: { 'reload': 'ctrl+alt+r', 'new-tab': 'ctrl+alt+t' } });
    expect(button('Reload').getAttribute('aria-keyshortcuts')).toBe('Alt+Control+R');
    expect(button('New tab').getAttribute('aria-keyshortcuts')).toBe('Alt+Control+T');
    expect(button('Bookmark this page').getAttribute('aria-keyshortcuts')).toBeNull();
  });

  it('goes back and forward as far as it can, and stops while it loads', async () => {
    await show();
    expect([button('Back').disabled, button('Forward').disabled]).toEqual([true, true]);
    await say('a', { canGoBack: true, isLoading: true });
    button('Back').click();
    expect(pages.last('control')).toEqual(['a', 'back']);
    button('Stop').click();
    expect(pages.last('control')).toEqual(['a', 'stop']);
  });
});

describe('the address', () => {
  it('is the page’s own, or where that is on its way to', async () => {
    await show();
    expect(input('Address').value, 'where its tab stood last').toBe('https://a.example/');
    await say('a', { url: 'https://a.example/next' });
    expect(input('Address').value).toBe('https://a.example/next');

    const field = input('Address');
    field.focus();
    field.value = 'https://typed.example';
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    await nextTick();
    await press('Enter');
    expect(pages.last('navigate')).toEqual(['a', 'https://typed.example']);
    expect(input('Address').value).toBe('https://typed.example');
  });

  it('has suggestions for what is typed, a moment after, and none once it is left', async () => {
    await show();
    const field = input('Address');
    const typed = async (text: string) => {
      field.value = text;
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      await nextTick();
    };
    const options = () => Array.from(document.querySelectorAll('[role=option]'), (option) => option.textContent);
    vi.useFakeTimers();
    try {
      field.focus();
      await typed('x');
      await typed('xy');
      expect(options()).toEqual([]);
      await vi.advanceTimersByTimeAsync(100);
      expect(options()).toEqual(['for xya.example/']);
      field.blur();
      await nextTick();
      expect(options()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('what the palette asks of it', () => {
  it('is done to the page that is up', async () => {
    await show();
    await askScreen('reload');
    expect(pages.last('control')).toEqual(['a', 'reload']);
    await askScreen('developer-tools');
    expect(pages.last('control')).toEqual(['a', 'devtools']);
    await askScreen('bookmark');
    expect(asks('bookmark')).toEqual([{ type: 'bookmark', url: 'https://a.example/', title: 'A', icon: '' }]);
    await askScreen('open-outside');
    expect(external).toEqual(['https://a.example/']);
    await askScreen('address');
    // The page would keep the keyboard from a field of the window
    expect([focused(), pages.last('focus')]).toEqual(['Address', [null]]);
    await askScreen('find');
    await nextTick();
    expect(focused()).toBe('Find in page');
  });

  it('is done each time it is asked', async () => {
    await show();
    await askScreen('close');
    await askScreen('close');
    expect(asks('close')).toEqual([
      { type: 'close', ids: ['a'] },
      { type: 'close', ids: ['a'] },
    ]);
  });

  it('is done once the screen is drawn, when that is opened for it', async () => {
    await show();
    unmountAll();
    await askScreen('find');
    await mount(BrowserCanvas, {}, (app) => provide(app, sys));
    await nextTick();
    expect(focused()).toBe('Find in page');
  });
});

describe('a key pressed over the page', () => {
  it('sizes it', async () => {
    await show();
    pages.press('+');
    expect(pages.last('setZoom')).toEqual(['a', 1.1]);
    await say('a', { zoom: 1.1 });
    pages.press('-');
    pages.press('0');
    expect(pages.told.filter(([what]) => what === 'setZoom')).toEqual([
      ['setZoom', 'a', 1.1],
      ['setZoom', 'a', 1],
      ['setZoom', 'a', 1],
    ]);
  });
});

describe('a bookmark', () => {
  it('is made and taken away with the star, and is for a page alone', async () => {
    await show({ tabs: [tab('a'), tab('b'), tab('new', { url: '' })], bookmarks: [bookmark('b')] });
    button('Bookmark this page').click();
    expect(asked).toEqual([{ type: 'bookmark', url: 'https://a.example/', title: 'A', icon: '' }]);

    const [, second, third] = document.querySelectorAll<HTMLElement>('[role=tab]');
    second.click();
    await nextTick();
    button('Remove bookmark').click();
    expect(asked.at(-1)).toEqual({ type: 'removeBookmark', url: 'https://b.example/' });

    third.click();
    await nextTick();
    expect(button('Bookmark this page').disabled).toBe(true);
    await askScreen('bookmark');
    expect(asked).toHaveLength(2);
  });

  it('is on the bar while the settings say so, and leads to its page', async () => {
    await show({ bookmarks: [bookmark('b')] });
    button('b marked').click();
    expect(pages.last('navigate')).toEqual(['a', 'https://b.example/']);

    unmountAll();
    sys.stop();
    stopFeTestRuntime();
    await show({ bookmarks: [bookmark('b')], settings: { showBookmarksBar: false, openLinksInApp: true } });
    expect(document.querySelector('nav')).toBeNull();
  });

  it('has a menu on the bar, which opens it in a tab of its own and takes it away', async () => {
    await show({ bookmarks: [bookmark('b')] });
    const askFor = async (element: Element) => {
      element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await nextTick();
    };
    await askFor(document.querySelector('nav')!);
    expect(document.querySelectorAll('[role=menu]')).toHaveLength(0);

    await askFor(button('b marked'));
    menuItem('Open in new tab').click();
    await closed();
    expect(asked).toEqual([{ type: 'open', window: 'main', url: 'https://b.example/' }]);
    await askFor(button('b marked'));
    menuItem('Remove bookmark').click();
    await closed();
    expect(asked.at(-1)).toEqual({ type: 'removeBookmark', url: 'https://b.example/' });
  });

  it('is in the list, which leads to its page and lets it go', async () => {
    await show({ bookmarks: [bookmark('b')], settings: { showBookmarksBar: false, openLinksInApp: true } });
    button('Bookmarks').click();
    await nextTick();
    button('Remove bookmark b marked').click();
    expect(asked).toEqual([{ type: 'removeBookmark', url: 'https://b.example/' }]);
    Array.from(document.querySelectorAll('button'))
      .find((each) => each.textContent?.includes('b.example'))!
      .click();
    await closed();
    expect(pages.last('navigate')).toEqual(['a', 'https://b.example/']);
  });
});

describe('words in the page', () => {
  const bar = () => document.querySelector('[role=search]');
  async function find(text: string) {
    await askScreen('find');
    await nextTick();
    const field = input('Find in page');
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();
  }

  it('are looked for as they are typed, and gone through', async () => {
    await show();
    await find('word');
    expect(pages.last('find')).toEqual(['a', 'word', undefined]);
    await say('a', { found: { at: 1, of: 12 } });
    expect(bar()?.textContent).toContain('1 of 12');

    await press('Enter');
    expect(pages.last('find')).toEqual(['a', 'word', 'next']);
    await press('Enter', { shiftKey: true });
    expect(pages.last('find')).toEqual(['a', 'word', 'previous']);

    await press('Escape');
    expect(bar()).toBeNull();
    expect([pages.last('find'), pages.last('focus')]).toEqual([['a', '', undefined], ['a']]);
  });

  it('are of one page: another tab ends it', async () => {
    await show();
    await find('word');
    document.querySelectorAll<HTMLElement>('[role=tab]')[1].click();
    await nextTick();
    expect(bar()).toBeNull();
    expect(pages.last('find')).toEqual(['a', '']);

    await askScreen('find');
    await nextTick();
    expect(input('Find in page').value).toBe('');
  });
});

describe('the menu', () => {
  it('opens the page in the system’s browser, and its developer tools', async () => {
    await show();
    await choose('Open in default browser');
    expect(external).toEqual(['https://a.example/']);
    await choose('Developer tools');
    expect(pages.last('control')).toEqual(['a', 'devtools']);
  });

  it('forgets what sites kept and the pages visited, once the person is sure', async () => {
    const prompts = fakePrompts({ confirm: false });
    await show({ prompts });
    await choose('Clear browsing data');
    expect(pages.last('clearData')).toBeUndefined();
    unmountAll();
    sys.stop();
    stopFeTestRuntime();

    const sure = fakePrompts({ confirm: true });
    await show({ prompts: sure });
    await choose('Clear browsing data');
    await vi.waitFor(() => expect(sure.notices).toMatchObject([{ kind: 'success' }]));
    expect([pages.last('clearData'), asked]).toEqual([[], [{ type: 'forgetVisits' }]]);
  });

  it('says when that didn’t work', async () => {
    const prompts = fakePrompts({ confirm: true });
    pages.bridge.clearData = () => Promise.reject(new Error('The disk is full'));
    await show({ prompts });
    await choose('Clear browsing data');
    await vi.waitFor(() => expect(prompts.notices).toMatchObject([{ kind: 'error', text: 'The disk is full' }]));
  });
});

describe('downloads', () => {
  it('are listed once there are any, each shown in its folder and taken off the list', async () => {
    await show();
    expect(document.querySelector('[aria-label=Downloads]')).toBeNull();
    pages.download([
      { id: 2, path: '/downloads/film.mov', state: 'progressing', received: 512, total: 2048 },
      { id: 1, path: '/downloads/a.zip', state: 'completed', received: 1024, total: 1024 },
    ]);
    await nextTick();
    button('Downloads').click();
    await nextTick();

    expect(Array.from(document.querySelectorAll('[role=dialog] li p'), (said) => said.textContent)).toEqual([
      'film.mov512 B of 2.0 KB',
      'a.zip1.0 KB',
    ]);
    // One under way is no file to show yet
    expect(document.querySelectorAll('[role=dialog] [aria-label^=Show]')).toHaveLength(1);
    button('Show a.zip in folder').click();
    expect(external).toEqual(['/downloads/a.zip']);
    button('Cancel film.mov').click();
    expect(pages.last('removeDownload')).toEqual([2]);
    button('Remove a.zip from the list').click();
    expect(pages.last('removeDownload')).toEqual([1]);
  });

  it('say how each goes: under way without a size, or broken off', async () => {
    await show();
    const isMarked = () => button('Downloads').querySelector('span') !== null;
    const said = () => document.querySelector('[role=dialog] li')?.textContent;
    pages.download([{ id: 1, path: 'C:\\Downloads\\a.zip', state: 'progressing', received: 512, total: 0 }]);
    await nextTick();
    expect(isMarked()).toBe(true);
    button('Downloads').click();
    await nextTick();
    expect(said()).toBe('a.zip512 B so far');
    pages.download([{ id: 1, path: 'C:\\Downloads\\a.zip', state: 'interrupted', received: 512, total: 0 }]);
    await nextTick();
    expect([said(), isMarked()]).toEqual(['a.zipInterrupted', false]);
  });
});

describe('the tabs', () => {
  const tabs = () => Array.from(document.querySelectorAll<HTMLElement>('[role=tab]'));
  const openMenuOf = (index: number) => tabs()[index].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  /** Chooses in the menu of a tab, going by those before the last to a menu further in */
  async function chooseOf(index: number, ...names: string[]) {
    openMenuOf(index);
    await nextTick();
    for (const name of names.slice(0, -1)) {
      menuItem(name).focus();
      await press('ArrowRight');
    }
    menuItem(names.at(-1)!).click();
    await closed();
  }

  it('are opened beside one, muted, and closed from their menu', async () => {
    await show();
    await chooseOf(1, 'Duplicate');
    expect(asks('open')).toEqual([{ type: 'open', window: 'main', url: 'https://b.example/', beside: 'b' }]);
    await chooseOf(1, 'Mute');
    expect(asked.at(-1)).toEqual({ type: 'mute', id: 'b', isMuted: true });
    setRows([tab('a'), tab('b', { isMuted: true })]);
    await nextTick();
    await chooseOf(1, 'Unmute');
    expect(asked.at(-1)).toEqual({ type: 'mute', id: 'b', isMuted: false });
    await chooseOf(0, 'Close');
    expect(asked.at(-1)).toEqual({ type: 'close', ids: ['a'] });
    // An empty one has nothing to open again
    setRows([tab('a', { url: '' })]);
    await nextTick();
    openMenuOf(0);
    await nextTick();
    expect(menuItem('Duplicate').ariaDisabled).toBe('true');
  });

  it('say in their menu which keys close the one that is up', async () => {
    await show({ shortcuts: { 'close-tab': 'ctrl+alt+w' } });
    openMenuOf(tabs().findIndex(({ ariaSelected }) => ariaSelected === 'true'));
    await nextTick();
    expect(menuItem('Close').getAttribute('aria-keyshortcuts')).toBe('Alt+Control+W');
  });

  it('have the icon of their page, once it can be drawn', async () => {
    await show({ tabs: [tab('a', { icon: 'https://a.example/1.ico' })] });
    const icon = () => tabs()[0].querySelector('img');
    expect(icon()?.src).toBe('https://a.example/1.ico');
    icon()!.dispatchEvent(new Event('error'));
    await nextTick();
    expect(icon()).toBeNull();
    setRows([tab('a', { icon: 'https://a.example/2.ico' })]);
    await nextTick();
    expect(icon()?.src).toBe('https://a.example/2.ico');
  });

  it('are muted where they can be heard', async () => {
    await show();
    await say('b', { isAudible: true });
    // The first of its buttons closes it
    const speaker = () => tabs()[1].querySelectorAll('button')[1];
    speaker().click();
    expect(asked).toEqual([{ type: 'mute', id: 'b', isMuted: true }]);
    // A muted one can be heard again from the same place
    setRows([tab('a'), tab('b', { isMuted: true })]);
    await say('b', { isAudible: false });
    speaker().click();
    expect(asked.at(-1)).toEqual({ type: 'mute', id: 'b', isMuted: false });
  });

  it('are put in a group of the next name and colour', async () => {
    const group: Group = { id: 'BrowserGroup-1', name: 'Group 1', color: 'blue', isCollapsed: false };
    await show({ tabs: [tab('a', { group: group.id }), tab('b')], groups: [group] });
    await chooseOf(1, 'Add to group', 'New group');
    expect(asked).toEqual([{ type: 'group', tab: 'b', name: 'Group 2', color: 'orange' }]);
  });

  it('are moved with the group each is in', async () => {
    const group: Group = { id: 'BrowserGroup-1', name: 'Group 1', color: 'blue', isCollapsed: false };
    await show({ tabs: [tab('a', { group: group.id }), tab('c'), tab('b')], groups: [group] });
    await chooseOf(2, 'Add to group', 'Group 1');
    // The tabs of a group stand together
    const tabs = [{ id: 'a', group: group.id }, { id: 'b', group: group.id }, { id: 'c' }];
    expect(asked).toEqual([{ type: 'arrange', window: 'main', tabs }]);
  });

  it('say that their page is loading', async () => {
    await show();
    await say('b', { isLoading: true });
    expect(tabs().map((each) => each.ariaLabel)).toEqual(['A', 'B, working']);
  });

  it('say that there are none, which a new one ends', async () => {
    await show();
    setRows([]);
    await nextTick();
    expect(document.body.textContent).toContain('No open tabs');
    expect(pages.last('setPlace')).toEqual([null]);
    expect(asks('open')).toEqual([]);
  });
});
