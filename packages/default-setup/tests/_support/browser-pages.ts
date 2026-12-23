// The main process's half of the browser as a window reaches it: a spec speaks for the pages, and finds what the window
// said of them.
import type { BrowserDownload, BrowserPage } from '@apackdev/sdk/fe';

type Bridge = NonNullable<Window['electronAPI']>['browser'];
type Heard<On extends (callback: never) => unknown> = On extends (callback: (...said: infer Said) => void) => unknown ? Said : never;

function channel<Said extends unknown[]>() {
  const listeners = new Set<(...said: Said) => void>();
  return {
    on: (listener: (...said: Said) => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    say: (...said: Said) => {
      for (const listener of listeners) listener(...said);
    },
  };
}

/** What was said before the window listened */
type SaidBefore = { pages?: Record<string, BrowserPage>; downloads?: BrowserDownload[] };
interface Playing {
  /** A page says something of itself */
  say: (...said: Heard<Bridge['onPage']>) => void;
  /** What the window last told of something */
  last: (to: keyof Bridge) => unknown[] | undefined;
}

/** `before` as a function is asked when the window asks, and may have the pages say more in the meantime */
export function fakePages(before: SaidBefore | ((playing: Playing) => Promise<SaidBefore>) = {}) {
  const told: [to: keyof Bridge, ...what: unknown[]][] = [];
  const tell =
    (to: keyof Bridge) =>
    (...what: unknown[]) =>
      void told.push([to, ...what]);

  const page = channel<Heard<Bridge['onPage']>>();
  const opened = channel<Heard<Bridge['onOpen']>>();
  const closed = channel<Heard<Bridge['onClose']>>();
  const key = channel<Heard<Bridge['onKey']>>();
  const downloads = channel<Heard<Bridge['onDownloads']>>();

  const bridge: Bridge = {
    setTabs: tell('setTabs'),
    setPlace: tell('setPlace'),
    navigate: tell('navigate'),
    control: tell('control'),
    setZoom: tell('setZoom'),
    find: tell('find'),
    focus: tell('focus'),
    removeDownload: tell('removeDownload'),
    getState: async () => ({ pages: {}, downloads: [], ...(typeof before === 'function' ? await before(playing) : before) }),
    clearData: async () => tell('clearData')(),
    onPage: page.on,
    onOpen: opened.on,
    onClose: closed.on,
    onKey: key.on,
    onDownloads: downloads.on,
  };

  const playing: Playing = { say: page.say, last: (to) => told.findLast(([name]) => name === to)?.slice(1) };
  return {
    ...playing,
    bridge,
    told,
    /** A page asks for a tab */
    open: opened.say,
    /** A page closes itself */
    close: closed.say,
    press: key.say,
    download: downloads.say,
  };
}
