// The preload IPC surface the host exposes to renderer and pack FE code alike.
// Lives in the SDK because packs consume it; fe/index.ts re-exports this module's type surface so anything
// importing '@apackdev/sdk/fe' sees the global in source and in declarations.
import type { Shortcut } from '../utils/shortcut.ts';
import type { BrowserDownload, BrowserKey, BrowserPage, BrowserPageAction, BrowserPagePlace, BrowserPageTab } from './browser-pages.ts';
import type { SpeechEvent } from './speech-event.ts';
import type { TerminalViewStream } from './terminal-views.ts';

/**
 * A direct window ↔ backend `MessagePort` channel wrapped by preload.
 * Matches `@apackdev/link`'s `Transport` contract structurally so the renderer host can pass it straight
 * to `dial(...)` with no adapter layer.
 *
 * @internal
 */
export interface _BackendPortTransport {
  send(message: string | Uint8Array): void;
  onData(listener: (message: string | Uint8Array) => void): void;
  onClose(listener: () => void): void;
  close(): void;
}

/**
 * What the main process tells every window about the API process.
 *
 * @internal
 */
export type _ApiStatusEvent =
  /** Up and answering. `reloaded` marks one whose predecessor was replaced on purpose: a development rebuild, not a crash */
  | { type: 'api:started'; startupId: string; reloaded?: boolean }
  /** Exited, with why; `restarting` says whether main starts it again */
  | { type: 'api:stopped'; error: { message: string; stack?: string }; restarting: boolean }
  | { type: 'api:restarting'; attempt: number; maxAttempts: number; startupId: string }
  /** Not started again: it can't be, or its restarts are used up */
  | { type: 'api:error'; error: string }
  /** A fatal error the process wrote before it exited; `source` is the part of it that caught the error */
  | { type: 'api:fatal'; message: string; stack?: string; source?: string };

/**
 * **The whole bridge, which is the one declaration of it.**
 *
 * `packages/preload` builds an object and asserts it `satisfies` this, so the compiler holds the exposed
 * surface and the declared one to each other in both directions: a member exposed and not declared is an
 * excess property, and one declared and not exposed is a missing one. Without it the two drift, and what
 * pack code then reaches for is `(window as any)`.
 *
 * **`Window.electronAPI` is a view of this, not this**: `PackFacingBridge` below drops host-only members a
 * window has and pack authors are not pointed at. Host code that needs one of those takes this type.
 *
 * **Host-only, and the underscore is what makes that checkable.** Publishing the whole bridge under a
 * pack-facing name would point pack authors at `backendPort` through a different door than the one the
 * pack-facing view closes; the pack rule `internal-package-imports` refuses pack code importing an `_`-prefixed export.
 *
 * @internal
 */
export interface _HostBridge {
  windowControls: {
    minimize: () => void;
    maximize: () => void;
    close: () => void;
  };
  surfaces: {
    popout: (surfaceId: string) => Promise<void>;
  };
  fileUtils: {
    selectDirectory: () => Promise<string | null>;
    selectPath: (options?: { allowMultiple?: boolean; type: 'file' | 'directory' | 'both' }) => Promise<string | string[] | null>;
    readFile: (filePath: string) => Promise<string>;
    readFileBase64: (filePath: string) => Promise<string>;
    /** The path of a dropped or picked `File`, which a browser doesn't give: the preload asks Electron's `webUtils` */
    getPathForFile: (file: File) => string;
  };
  shell: {
    openExternal: (url: string) => Promise<void>;
    /**
     * Opens a link that a program in a terminal printed or declared, under the terminal's own policy: http, https and mailto
     * open, and any other scheme and an address with credentials are refused. Answers whether the link was opened.
     */
    openTerminalLink: (url: string) => Promise<boolean>;
    showItemInFolder: (filePath: string) => Promise<void>;
    openPath: (filePath: string) => Promise<void>;
    /** Moves a file or a folder to the system's trash. Answers whether it is there: not every disk has one */
    trashItem: (filePath: string) => Promise<boolean>;
  };
  clipboard: {
    /**
     * Puts `text` on the system clipboard, from the main process, which needs no focus. A window's own write is refused
     * by the browser while its document is not focused, and a program's write arrives when the person is elsewhere.
     * Answers whether the text was written: text too large to hold is refused, not cut.
     */
    writeText: (text: string) => Promise<boolean>;
  };
  notify: {
    /**
     * Shows a system notification, from the main process, which needs no focus. A window cannot show one while its
     * document is not focused, which is when a terminal's bell asks for one. Answers whether it was shown: a title or
     * body that is not text, or longer than the most it may hold, is refused rather than cut. A `tag` identifies the
     * notification: an ask whose tag was already shown recently is not shown again, so one event asked for by several
     * windows shows once. Without a tag every ask is shown.
     */
    show: (title: string, body: string, tag?: string) => Promise<boolean>;
  };
  media: {
    /** Keeps a picture with an entity, answering the address to show it by: `media://<entity id>/<file>` */
    upload: (entityId: string, base64Data: string, mimeType: string) => Promise<string>;
  };
  speechRecognition: {
    start: (lang?: string) => Promise<void>;
    stop: () => Promise<void>;
    isAvailable: () => Promise<{ available: boolean }>;
    onEvent: (callback: (event: SpeechEvent) => void) => () => void;
  };
  zoom: {
    getZoomFactor: () => number;
    notifyZoomChanged: (factor: number) => void;
  };
  apiStatus: {
    getStatus: () => Promise<{
      running: boolean;
      error?: { message: string; stack?: string };
      restartAttempts: number;
      startupId: string;
      logPath: string;
      rendererLogPath: string;
      appEventsLogPath: string;
    }>;
    relaunch: () => Promise<void>;
    /** Opens the app's own log file in the system viewer. Host-only; the error page is its one caller */
    openLogFile: () => Promise<void>;
    /** Reloads this window */
    reload: () => Promise<void>;
    onEvent: (callback: (event: _ApiStatusEvent) => void) => () => void;
  };
  rendererLog: {
    write: (entry: {
      level?: 'debug' | 'info' | 'warn' | 'error';
      source?: string;
      message?: string;
      stack?: string;
      meta?: unknown;
      fatal?: boolean;
    }) => Promise<void>;
  };
  /** The in-app browser's pages, each in a view over the window's own page (`browser-pages.ts`) */
  browser: {
    /**
     * The tabs this window has, and which of them is up. A page opens when its tab first is with a place to be drawn in,
     * and closes when its tab is no longer among them.
     */
    setTabs: (tabs: readonly BrowserPageTab[], shown: string | null) => void;
    /** Where the page that is up is drawn, and null while it isn't: it would cover whatever of the window is there */
    setPlace: (place: BrowserPagePlace | null) => void;
    navigate: (tab: string, url: string) => void;
    control: (tab: string, action: BrowserPageAction) => void;
    setZoom: (tab: string, zoom: number) => void;
    /** Marks where a page has `text`, from the start or `step` from the place marked last. '' ends it. */
    find: (tab: string, text: string, step?: 'next' | 'previous') => void;
    /** Gives the keyboard to a page, or with null back to the window: a field of the window has it only then */
    focus: (tab: string | null) => void;
    /** What was said before this window listened: by its pages, and of the downloads */
    getState: () => Promise<{ pages: Record<string, BrowserPage>; downloads: BrowserDownload[] }>;
    /** Takes a download off the list, stopping one that is under way. A file that is there stays. */
    removeDownload: (id: number) => void;
    /** Signs out of every site, and forgets all that was kept of them */
    clearData: () => Promise<void>;
    /** Hears what a page says of itself, each time as much as changed */
    onPage: (callback: (tab: string, said: Partial<BrowserPage>) => void) => () => void;
    /** Hears of a window or tab a page asked for */
    onOpen: (callback: (url: string, from: string) => void) => () => void;
    /** Hears that a page closed itself */
    onClose: (callback: (tab: string) => void) => () => void;
    onKey: (callback: (key: BrowserKey) => void) => () => void;
    onDownloads: (callback: (downloads: BrowserDownload[]) => void) => () => void;
  };
  /**
   * What is pressed over a page of the in-app browser, which has the keyboard to itself while it has it: its window hears
   * of the shortcuts it asked for, and of no others. Host-only.
   */
  pageKeys: {
    /** The shortcuts that are the window's, as they are pressed here (`asPressed`). No page hears of them */
    setShortcuts: (shortcuts: readonly Shortcut[]) => void;
    /** Hears of one that was pressed, and of each time it is repeated while it is held down */
    onPressed: (callback: (shortcut: Shortcut, isRepeat: boolean) => void) => () => void;
    /** Gives the keyboard to the page one was last pressed over again, as soon as that is on the screen */
    giveBack: () => void;
  };
  /** What needs the person, told outside the app's windows. Host-only. */
  attention: {
    /**
     * What this window lists now. A person who is in another app has a notification for each, until no window lists it any
     * more, and the app's icon says how many are `waiting`
     */
    set: (notices: readonly _AttentionNotice[], waiting: number) => void;
    /** Hears of the one whose notification was clicked: in the main window, which is in front by then */
    onOpen: (callback: (key: string) => void) => () => void;
  };
  /** What was typed in this window and isn't saved, which the app keeps on disk. Host-only: a feature has `useDraft` */
  drafts: {
    /**
     * Those there are for this window, each by its name. `surface` is the one a popout shows. The main window's are also
     * those of the popouts that have been closed
     */
    read: (surface?: string) => Promise<(readonly [name: string, draft: unknown])[]>;
    /** Keeps one in the place of what was there under its name, or lets go of it (`undefined`). It rejects when it can't */
    keep: (name: string, draft: unknown) => Promise<void>;
    /** Hears that a popout was closed which has some, by the surface it showed: in the main window, which has them from its next start on */
    onLeft: (callback: (surface: string) => void) => () => void;
    /** Deletes those of every window, and keeps none until the app starts again, which it is about to: all of its data was erased */
    erase: () => Promise<void>;
  };
  protocolAction: {
    onAction: (callback: (data: { action: string; params: Record<string, string> }) => void) => () => void;
  };
  /** A newer version of the app, which is installed when the person says so. Host-only. */
  update: {
    /** What there is now, which is nothing until one was found */
    get: () => Promise<_AppUpdate | null>;
    /** Hears of one, and of every step it takes */
    onChange: (callback: (update: _AppUpdate | null) => void) => () => void;
    /** Hears that the person asked for it in the app's menu: in the main window, which is in front by then */
    onOpen: (callback: () => void) => () => void;
    /** Downloads it, checks it and puts it beside the app, whose place it takes as that quits */
    install: () => void;
    /** Gives it up, also where it is ready by the time this is heard */
    cancel: () => void;
    /** Quits the app and starts the new version, once that is `ready` */
    restart: () => void;
  };
  tour: {
    /**
     * Shows a person around in a copy of the app, which drives itself over made-up work and touches nothing of theirs.
     * Resolves once its window is there, and brings the one that is open to the front. Whoever closes it is back here.
     * Asked in the copy, it begins again in another one
     */
    open: () => Promise<void>;
  };
  terminal: {
    /**
     * Connects this window to a terminal broker, to draw its sessions. The main process holds the socket, since a
     * sandboxed window can open none, and has made sure of the broker before the first byte arrives.
     * Reached through `terminalViews` (`@apackdev/sdk/fe`), not from here.
     */
    views: (target?: string) => TerminalViewStream;
  };
  /**
   * Direct `MessagePort` channels brokered by Electron main between this window and the API `UtilityProcess`.
   * Preload holds each DOM `MessagePort`, closes it on `pagehide` or when main reports backend exit, and
   * automatically delivers a fresh transport whenever the backend restarts or reloads. Host-only.
   */
  backendPort: {
    connect: (onPort: (transport: _BackendPortTransport, info: { generation: number }) => void) => () => void;
  };
  rendererReady: () => void;
  startupId?: string;
}

/**
 * What the system tells a person of one thing that needs them. Its texts are plain, and a program's word as often as not
 *
 * @internal
 */
export interface _AttentionNotice {
  /** Its own among everything that ever needs them: they are told of it once */
  key: string;
  title: string;
  body: string;
}

/**
 * A newer version of the app than the one that runs, and how far it is from taking its place
 *
 * @internal
 */
export interface _AppUpdate {
  version: string;
  /** The version that runs */
  current: string;
  /** Its page, which says what is new and has its files */
  page: string;
  step:
    /** Nothing was done yet. An app that can't replace itself has the person get it from its page */
    | { is: 'available'; canInstall: boolean }
    /** This much of the download is there, from 0 to 1. Once all of it is, it is unpacked and checked */
    | { is: 'downloading'; part: number }
    /** It lies beside the app. `refusal` says why the app didn't restart when it was asked to */
    | { is: 'ready'; refusal?: string }
    /** The app is as it was. `message` says why, and what the person can do */
    | { is: 'failed'; message: string };
}

/**
 * The bridge as pack code sees it, which is what `window.electronAPI` is declared as.
 *
 * Host-only members (`backendPort`, `pageKeys`, `attention`, `drafts`, `update` and `apiStatus.openLogFile`) are omitted
 * so pack authors are not pointed at the host's own transport, keys, list, files, installer and logs.
 */
type PackFacingBridge = Omit<_HostBridge, 'backendPort' | 'pageKeys' | 'attention' | 'drafts' | 'update'> & {
  apiStatus: Omit<_HostBridge['apiStatus'], 'openLogFile'>;
};

declare global {
  interface Window {
    electronAPI?: PackFacingBridge;
  }
}
