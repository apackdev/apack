// The pages of the in-app browser that one window has, each in a view that lies over the window's own page.
//
// Which tabs there are, which one is up and where it is drawn is the window's to say, and it is told what each page says
// of itself. So nothing is kept here but the pages: a tab closed or a window gone takes them along, and what they were is in
// their tabs' rows.
import { WebContentsView, type BrowserWindow, type Session } from 'electron';
import type { BrowserKey, BrowserPage, BrowserPageAction, BrowserPagePlace, BrowserPageTab } from '@apackdev/sdk/fe';
import { shortcutOf, webUrlProblem, type Shortcut } from '@apackdev/sdk/utils/pure';
import { tellWindow } from '../../ipc.ts';

/** What pressed over a page is the window's to do, which would otherwise not hear of it: a page has the keyboard to itself */
const KEYS: Record<BrowserKey, true> = { t: true, w: true, r: true, l: true, d: true, f: true, '=': true, '+': true, '-': true, '0': true };
const isBrowserKey = (key: string): key is BrowserKey => Object.hasOwn(KEYS, key);

/** The code of a load that was given up: another began, or it was stopped, or it is a download */
const ABORTED = -3;

/** A page says its icon as it has loaded. One that said none this long after has the icon that was said last */
const ICON_MS = 250;

interface OpenPage {
  view: WebContentsView;
  said: BrowserPage;
}

export type WindowPages = ReturnType<typeof createWindowPages>;

/** `session` is asked for with the first page that opens */
export function createWindowPages(window: BrowserWindow, session: () => Session) {
  const pages = new Map<string, OpenPage>();
  let tabs: readonly BrowserPageTab[] = [];
  let shown: string | null = null;
  let place: BrowserPagePlace | null = null;
  /** What is the window's of what is pressed over a page */
  let shortcuts: ReadonlySet<Shortcut> = new Set();
  /** The page that one was last pressed over, and whether it is to have the keyboard again once it is drawn */
  let pressedOver: string | undefined;
  let isGivingBack = false;

  /** Tells the window what is news of a page */
  function say(id: string, facts: Partial<BrowserPage>): void {
    const page = pages.get(id);
    if (!page) return;
    const news = Object.fromEntries(Object.entries(facts).filter(([fact, now]) => page.said[fact as keyof BrowserPage] !== now));
    if (Object.keys(news).length === 0) return;
    page.said = { ...page.said, ...news };
    tellWindow(window, 'browser:page', id, news);
  }

  /** Draws the page that is up, opening it if it isn't, and none of the others */
  function draw(): void {
    const tab = place && tabs.find(({ id }) => id === shown);
    if (tab && tab.url !== '' && !pages.has(tab.id)) open(tab).loadURL(tab.url).catch(failed);
    const up = tab && pages.get(tab.id);
    const drawn = up?.said.problem === null ? up.view : undefined;

    const isLeft = pages.values().some(({ view }) => view !== drawn && view.webContents.isFocused());
    if (place) drawn?.setBounds(place);
    for (const { view } of pages.values()) view.setVisible(view === drawn);
    // The keyboard goes on to what is drawn instead of the page that had it
    if (isLeft) (drawn ?? window).webContents.focus();
    // Settled by the first tab that is up again, whichever that is
    if (isGivingBack && tab) {
      isGivingBack = false;
      if (tab.id === pressedOver) drawn?.webContents.focus();
    }
  }

  function open({ id, isMuted }: BrowserPageTab): WebContentsView['webContents'] {
    const view = new WebContentsView({
      webPreferences: { session: session(), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false },
    });
    const page: OpenPage = {
      view,
      said: {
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
      },
    };
    pages.set(id, page);
    view.setVisible(false);
    window.contentView.addChildView(view);

    const { webContents: contents } = view;
    contents.setAudioMuted(isMuted);
    const history = () => ({
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
    });

    /** What Electron said last for an icon, be it of another site: it says one only when it is another than that */
    let lastIcon = '';
    let iconTimer: NodeJS.Timeout | undefined;
    contents.on('did-start-loading', () => say(id, { isLoading: true }));
    contents.on('did-stop-loading', () => {
      say(id, { isLoading: false });
      clearTimeout(iconTimer);
      iconTimer = setTimeout(() => {
        if (page.said.problem === null && /^https?:/.test(page.said.url)) say(id, { icon: lastIcon });
      }, ICON_MS);
    });
    contents.on('did-navigate', (_event, url) => {
      clearTimeout(iconTimer);
      // A title is said only when it is another, too
      const title = url === page.said.url ? page.said.title : '';
      // The pages of one site share an icon as a rule
      const icon = URL.parse(url)?.origin === URL.parse(page.said.url)?.origin ? page.said.icon : '';
      say(id, { url, title, icon, problem: null, found: null, zoom: contents.getZoomFactor(), ...history() });
      draw();
    });
    contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) say(id, { url, ...history() });
    });
    contents.on('did-fail-load', (_event, code, problem, url, isMainFrame) => {
      if (!isMainFrame || code === ABORTED) return;
      say(id, { url, title: '', icon: '', problem: problem || `Error ${code}`, found: null, ...history() });
      draw();
    });
    contents.on('render-process-gone', (_event, { reason }) => {
      if (reason === 'clean-exit') return;
      say(id, { problem: 'The page stopped unexpectedly', isLoading: false });
      draw();
    });
    contents.on('page-title-updated', (_event, title) => say(id, { title }));
    contents.on('page-favicon-updated', (_event, [icon]) => {
      if (!icon) return;
      lastIcon = icon;
      say(id, { icon });
    });
    contents.on('audio-state-changed', ({ audible }) => say(id, { isAudible: audible }));
    contents.on('found-in-page', (_event, { activeMatchOrdinal, matches }) => say(id, { found: { at: activeMatchOrdinal, of: matches } }));

    contents.on('zoom-changed', (_event, direction) => tellWindow(window, 'browser:key', direction === 'in' ? '+' : '-'));
    contents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const isMac = process.platform === 'darwin';
      const { key, code, meta: metaKey, control: ctrlKey, alt: altKey, shift: shiftKey, isComposing } = input;
      const typed = key.toLowerCase();
      // A letter with Shift is another command, while some keyboards have a sign only so
      const isOther = altKey || (shiftKey && /[a-z]/.test(typed));
      if ((isMac ? metaKey : ctrlKey) && !isOther && isBrowserKey(typed)) {
        event.preventDefault();
        tellWindow(window, 'browser:key', typed);
        return;
      }
      const shortcut = shortcutOf({ key, code, metaKey, ctrlKey, altKey, shiftKey, isComposing }, isMac);
      if (!shortcut || !shortcuts.has(shortcut)) return;
      event.preventDefault();
      pressedOver = id;
      tellWindow(window, 'browser:shortcut', shortcut, input.isAutoRepeat);
    });

    // A window it asks for is a tab here. The address is the page's word, so only one that a link may have is taken.
    contents.setWindowOpenHandler(({ url }) => {
      if (webUrlProblem(url) === undefined) tellWindow(window, 'browser:open', url, id);
      return { action: 'deny' };
    });
    contents.once('destroyed', () => {
      if (pages.get(id) !== page) return;
      pages.delete(id);
      tellWindow(window, 'browser:close', id);
    });
    return contents;
  }

  function close(id: string): void {
    const page = pages.get(id);
    if (!page) return;
    pages.delete(id);
    if (!window.isDestroyed()) window.contentView.removeChildView(page.view);
    page.view.webContents.close();
  }

  return {
    setTabs(next: readonly BrowserPageTab[], up: string | null): void {
      tabs = next;
      shown = up;
      // Before any is closed, since one that is may have the keyboard
      draw();
      const kept = new Map(tabs.map((tab) => [tab.id, tab]));
      for (const [id, { view }] of pages) {
        const tab = kept.get(id);
        if (tab) view.webContents.setAudioMuted(tab.isMuted);
        else close(id);
      }
    },

    setPlace(next: BrowserPagePlace | null): void {
      place = next;
      // It was taken off the screen after it was to have the keyboard, so the person went elsewhere
      if (!place) isGivingBack = false;
      draw();
    },

    /** Sends a page somewhere and gives it the keyboard, opening it for a tab that had none */
    navigate(id: string, url: string): void {
      const tab = tabs.find((each) => each.id === id);
      if (!tab) return;
      const contents = pages.get(id)?.view.webContents ?? open(tab);
      contents.loadURL(url).catch(failed);
      isGivingBack = false;
      draw();
      contents.focus();
    },

    control(id: string, action: BrowserPageAction): void {
      const contents = pages.get(id)?.view.webContents;
      if (!contents) return;
      const actions: Record<BrowserPageAction, () => void> = {
        back: () => contents.navigationHistory.goBack(),
        forward: () => contents.navigationHistory.goForward(),
        reload: () => contents.reload(),
        stop: () => contents.stop(),
        devtools: () => (contents.isDevToolsOpened() ? contents.closeDevTools() : contents.openDevTools({ mode: 'detach' })),
      };
      actions[action]();
    },

    setZoom(id: string, zoom: number): void {
      pages.get(id)?.view.webContents.setZoomFactor(zoom);
      say(id, { zoom });
    },

    find(id: string, text: string, step?: 'next' | 'previous'): void {
      const page = pages.get(id);
      if (!page) return;
      const { webContents: contents } = page.view;
      // A page gone to since has nothing marked to step on from
      if (text) contents.findInPage(text, { findNext: step === undefined || !page.said.found, forward: step !== 'previous' });
      else {
        contents.stopFindInPage('keepSelection');
        say(id, { found: null });
      }
    },

    focus(id: string | null): void {
      const page = id === null ? window : pages.get(id)?.view;
      isGivingBack = false;
      page?.webContents.focus();
    },

    setShortcuts(next: readonly Shortcut[]): void {
      shortcuts = new Set(next);
    },

    /** Gives the keyboard to the page a shortcut was last pressed over again, once it is drawn. What had it meanwhile is gone */
    giveBackKeys(): void {
      isGivingBack = true;
      draw();
    },

    /** What every open page says of itself */
    state: (): Record<string, BrowserPage> => Object.fromEntries([...pages].map(([id, { said }]) => [id, said])),

    closeAll(): void {
      for (const id of pages.keys()) close(id);
    },
  };
}

/** What becomes of a load is in what the page says; its promise has nothing to add */
function failed(): void {}
