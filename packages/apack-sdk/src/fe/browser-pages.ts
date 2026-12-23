// What a window and the main process say of the in-app browser's pages. A page is another site's, in a view that lies
// over the window's own: the main process has the view, and the window, which has its tab, says where it goes.

/** A tab of the window, as much of it as its page needs */
export interface BrowserPageTab {
  id: string;
  /** Where its page opens. From then on the page goes where it is sent or finds its way to. A tab with '' has none yet. */
  url: string;
  isMuted: boolean;
}

/** What a page says of itself */
export interface BrowserPage {
  url: string;
  title: string;
  /** The address of its icon, '' without one */
  icon: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isAudible: boolean;
  /** How large it is drawn, 1 being its own size */
  zoom: number;
  /** Which place that has the words looked for is marked, of how many, and null when none are looked for */
  found: { at: number; of: number } | null;
  /** Why nothing of its address is drawn, and null when something is */
  problem: string | null;
}

/** What is done to a page. `devtools` opens the developer tools, or closes them. */
export type BrowserPageAction = 'back' | 'forward' | 'reload' | 'stop' | 'devtools';

/** What is pressed with the command key while a page has the keyboard, and is for its window to do */
export type BrowserKey = 't' | 'w' | 'r' | 'l' | 'd' | 'f' | '=' | '+' | '-' | '0';

/** A file a page gave, since the app started */
export interface BrowserDownload {
  id: number;
  /** Where the person had it kept */
  path: string;
  state: 'progressing' | 'completed' | 'interrupted';
  received: number;
  /** Its size in bytes, 0 when the site didn't say */
  total: number;
}

/** Where in a window a page goes, in the window's own measure */
export interface BrowserPagePlace {
  x: number;
  y: number;
  width: number;
  height: number;
}
