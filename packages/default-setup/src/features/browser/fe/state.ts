// The browser in one window: which of its tabs is up, and what their pages say of themselves. The tabs are rows, which the
// window follows; the pages are the main process's, which is told the tabs and sends their news. This runs while another
// surface is drawn, as the pages do.
import { surfaceStorage, type BrowserDownload, type BrowserPage, type SurfaceLifecycleEvent } from '@apackdev/sdk/fe';
import { openSurface } from '#generated/fe.ts';
import { ref } from '#generated/ref.ts';
import { state, type PackNet } from '#generated/state.ts';
import { pageKey } from '../address.ts';
import type { BrowserSettings, BrowserTabId, BrowserWindow } from '../be/types.ts';
import type { ScreenTask } from '../tasks.ts';
import { tabId, tabUp, type Group, type Tab } from './tabs.ts';

type Asks = PackNet['systems']['browser']['asks'];

interface BrowserData {
  settings: Partial<BrowserSettings>;
  /** Whose tabs these are, once the window has said what it is */
  window: BrowserWindow | undefined;
  /** The browser is what the window shows */
  isShown: boolean;
  /** Once they are read */
  tabs: Tab[] | undefined;
  groups: Group[];
  /** The tab that is up */
  active: BrowserTabId | undefined;
  /** What the page of a tab has said, for each tab that has one */
  pages: Record<string, Partial<BrowserPage>>;
  /** Once the main process has said, which it does with the pages there are */
  downloads: BrowserDownload[] | undefined;
  /** Where a page was last sent, until it is there */
  going: { tab: BrowserTabId; url: string; isTyped: boolean } | undefined;
  /** What the screen was asked to do, until it does */
  task: ScreenTask | undefined;
}

type BrowserShape = {
  data: BrowserData;
  /** What the main process says of the pages, and that something the browser starts from is known */
  internal:
    | { type: 'PAGE.SAID'; tab: string; said: Partial<BrowserPage> }
    | { type: 'PAGE.OPENED'; url: string; from: string }
    | { type: 'PAGE.CLOSED'; tab: string }
    | { type: 'DOWNLOADS'; downloads: BrowserDownload[] }
    | { type: 'BEGIN' };
  calls: {
    open: { readonly many: Omit<Asks['open']['args'], 'window'> };
    close: { readonly many: Asks['close']['args'] };
    page: { readonly many: Asks['page']['args'] };
  };
};

export type BrowserEvents =
  | SurfaceLifecycleEvent
  | { type: 'FEATURE_SETTINGS_UPDATED'; settings: BrowserSettings }
  /** A link from anywhere in the app (`openLink`), for a tab here or for the system's browser */
  | { type: 'LINK.OPEN'; url: string }
  /** Opens a tab, which is then up: at an address, or for one to be typed */
  | { type: 'OPEN'; url?: string; beside?: BrowserTabId }
  | { type: 'SELECT'; id: BrowserTabId }
  /** A page, in the tab that has it, or in one of its own */
  | { type: 'SHOW'; url: string }
  | { type: 'TASK.DO'; task: ScreenTask }
  | { type: 'TASK.TAKEN' }
  /** Sends the page that is up somewhere */
  | { type: 'GO'; url: string; isTyped: boolean };

/** The bridge's half for the pages. There is none where the app's code runs outside its windows. */
const pagesBridge = () => (typeof window === 'undefined' ? undefined : window.electronAPI?.browser);

/** What a window's browser had up last, for when that window opens again, and for one of its own to start with */
const lastUp = {
  get: (window: BrowserWindow): Pick<Tab, 'id' | 'url'> | undefined => {
    const kept = surfaceStorage(ref('browser')).get(`up:${window}`);
    return kept ? (JSON.parse(kept) as Pick<Tab, 'id' | 'url'>) : undefined;
  },
  set: (window: BrowserWindow, tab: Pick<Tab, 'id' | 'url'>) => surfaceStorage(ref('browser')).set(`up:${window}`, JSON.stringify(tab)),
};

const browserState = state<BrowserShape, BrowserEvents>()({
  data: {
    settings: {},
    window: undefined,
    isShown: false,
    tabs: undefined,
    groups: [],
    active: undefined,
    pages: {},
    downloads: undefined,
    going: undefined,
    task: undefined,
  },

  setup: ({ raise }) => {
    const bridge = pagesBridge();
    const heard = bridge && [
      bridge.onPage((tab, said) => raise({ type: 'PAGE.SAID', tab, said })),
      bridge.onOpen((url, from) => raise({ type: 'PAGE.OPENED', url, from })),
      bridge.onClose((tab) => raise({ type: 'PAGE.CLOSED', tab })),
      bridge.onDownloads((downloads) => raise({ type: 'DOWNLOADS', downloads })),
    ];
    return () => heard?.forEach((stop) => stop());
  },

  follows: (follow) => ({
    tabs: follow('browser', 'tabs', {
      from: ['window'],
      args: ({ window }) => window && { window },
      updated: (update, { data, raise }) => {
        if (!update.ok) return;
        const { tabs, groups } = update.value;
        const up = data.active ?? (data.window && lastUp.get(data.window)?.id);
        const isOpen = (id: string) => tabs.some((tab) => tab.id === id);
        if (!data.tabs) raise({ type: 'BEGIN' });
        return {
          data: {
            tabs,
            groups,
            active: tabUp(data.tabs ?? [], tabs, up),
            pages: Object.fromEntries(Object.entries(data.pages).filter(([id]) => isOpen(id))),
          },
        };
      },
    }),
  }),

  loads: (load) => ({
    /** What was said before this listened. What it has heard since is newer. */
    said: load({
      work: () => pagesBridge()?.getState(),
      done: (outcome, { data, call, raise }) => {
        const said = (outcome.ok && outcome.value) || { pages: {}, downloads: [] };
        const pages: BrowserData['pages'] = { ...said.pages };
        for (const [id, news] of Object.entries(data.pages)) pages[id] = { ...pages[id], ...news };
        // A tab isn't written while the window has no connection
        for (const [id, { url, title, icon }] of Object.entries(pages)) if (url) call('page', { id: tabId(id), url, title, icon });
        raise({ type: 'BEGIN' });
        return { data: { pages, downloads: data.downloads ?? said.downloads } };
      },
    }),
    /** The main process has the tabs this window has */
    told: load({
      from: ['tabs', 'active'],
      args: ({ tabs, active }) => tabs && { tabs: tabs.map(({ id, url, isMuted }) => ({ id, url, isMuted })), up: active ?? null },
      work: ({ tabs, up }) => pagesBridge()?.setTabs(tabs, up),
      done: () => {},
    }),
    /** Every window runs this, and only the one that shows the browser says what was up last */
    kept: load({
      from: ['window', 'isShown', 'tabs', 'active'],
      args: ({ window, isShown, tabs, active }) => {
        const tab = tabs?.find(({ id }) => id === active);
        return window && isShown && tab && { window, tab: { id: tab.id, url: tab.url } };
      },
      work: ({ window, tab }) => lastUp.set(window, tab),
      done: () => {},
    }),
  }),

  calls: ({ many }) => ({
    open: many('browser', 'open', {
      args: (tab, { window }) => ({ window: window ?? 'main', ...tab }),
      done: (outcome) => (outcome.ok ? { data: { active: outcome.value } } : undefined),
    }),
    close: many('browser', 'close', { done: () => {} }),
    page: many('browser', 'page', { done: () => {} }),
  }),

  on: {
    SURFACE_STARTED: ({ ownsAppLayout }) => ({ data: { window: ownsAppLayout ? 'main' : 'popout' } }),
    SURFACE_ACTIVATED: (_event, { raise }) => {
      raise({ type: 'BEGIN' });
      return { data: { isShown: true } };
    },
    SURFACE_DEACTIVATED: () => ({ data: { isShown: false } }),
    FEATURE_SETTINGS_UPDATED: ({ settings }) => ({ data: { settings } }),

    'LINK.OPEN': ({ url }, { data, call }) => {
      if (data.settings.openLinksInApp === false) {
        void window.electronAPI?.shell.openExternal(url);
        return;
      }
      call('open', { url });
      openSurface('browser');
    },
    OPEN: ({ url, beside }, { call }) => {
      call('open', { ...(url && { url }), ...(beside && { beside }) });
    },
    SELECT: ({ id }) => ({ data: { active: id } }),
    SHOW: ({ url }, { data, call }) => {
      const there = data.tabs?.find((tab) => pageKey(tab.url) === pageKey(url));
      if (there) return { data: { active: there.id } };
      call('open', { url });
    },
    'TASK.DO': ({ task }) => ({ data: { task } }),
    'TASK.TAKEN': () => ({ data: { task: undefined } }),
    GO: ({ url, isTyped }, { data, call }) => {
      if (!data.active) {
        call('open', { url });
        return;
      }
      pagesBridge()?.navigate(data.active, url);
      return { data: { going: { tab: data.active, url, isTyped } } };
    },
  },

  internal: {
    'PAGE.SAID': ({ tab, said }, { data, call }) => {
      const page = { ...data.pages[tab], ...said };
      const { url, title, icon } = said;
      const isGoing = data.going?.tab === tab;
      // It is at another page, or at last at the one that couldn't be drawn
      const isVisit = (url !== undefined || said.problem === null) && !page.problem;
      if (isVisit || url !== undefined || title !== undefined || icon !== undefined) {
        const visit = isGoing && data.going?.isTyped ? ('typed' as const) : ('followed' as const);
        call('page', { id: tabId(tab), url, title, icon, ...(isVisit && { visit }) });
      }
      const isThere = isGoing && (url !== undefined || said.isLoading === false);
      return { data: { pages: { ...data.pages, [tab]: page }, ...(isThere && { going: undefined }) } };
    },
    'PAGE.OPENED': ({ url, from }, { call }) => {
      call('open', { url, beside: tabId(from) });
    },
    'PAGE.CLOSED': ({ tab }, { call }) => {
      call('close', { ids: [tabId(tab)] });
    },
    DOWNLOADS: ({ downloads }) => ({ data: { downloads } }),

    /**
     * Gives a browser that is shown something to show, once what it starts from is known: a window of its own the page
     * that the main window has up, and any other an empty tab when it has none.
     */
    BEGIN: (_event, { data, snapshot, call }) => {
      const { window, isShown, tabs, pages, downloads } = data;
      // A tab on its way is what the browser is shown for
      if (!isShown || !tabs || !downloads || snapshot.pending.open > 0) return;
      const isNew = window === 'popout' && Object.keys(pages).length === 0;
      const url = isNew ? lastUp.get('main')?.url : undefined;
      const there = url && tabs.find((tab) => tab.url === url);
      if (there) return { data: { active: there.id } };
      if (url || tabs.length === 0) call('open', { ...(url && { url }) });
    },
  },
});

export default browserState;
