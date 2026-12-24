import { EventEmitter } from 'node:events';

// Electron's `app`, as much of it as the main process's own modules use. A test asks for the module under
// test, not for Electron, so the parts that talk to a running browser process stand in as recorded calls.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const app = {
  isPackaged: false,
  name: 'apack',
  paths: new Map<string, string>(),
  setNameCalls: [] as string[],
  setName(name: string) {
    this.name = name;
    this.setNameCalls.push(name);
  },
  setPath(key: string, value: string) {
    this.paths.set(key, value);
  },
  getPath(key: string): string {
    // What Electron answers before anything overrides it: the platform's directory for this app name
    return this.paths.get(key) ?? `/platform/${key}/${this.name}`;
  },
  getVersion: () => '0.0.0-test',
  getAppPath: () => '/stub/app',
  /** The count on the app's icon */
  badge: 0,
  setBadgeCount(count: number): boolean {
    this.badge = count;
    return true;
  },
};

/** Puts `app` back as a fresh Electron would hand it over, between tests. */
export function resetElectronStub(): void {
  shell.opened.length = shell.trashed.length = 0;
  BrowserWindow.open.length = 0;
  BrowserWindow.focused = null;
  clipboard.written.length = 0;
  notifications.shown.length = 0;
  notifications.left.length = 0;
  notifications.supported = true;
  clipboard.current = '';
  ipcMain.handlers.clear();
  ipcMain.listeners.clear();
  protocol.schemes.clear();
  protocol.files.clear();
  app.isPackaged = false;
  app.name = 'apack';
  app.paths.clear();
  app.setNameCalls.length = 0;
  app.badge = 0;
  powerMonitor.listeners.clear();
  nativeTheme.removeAllListeners();
  nativeTheme.shouldUseDarkColors = true;
  session.defaultSession = new SessionStub();
  session.partitions.clear();
}

/** The handlers a window registered, so a test invokes one as the renderer would */
export const ipcMain = {
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  listeners: new Map<string, ((event: unknown, ...args: unknown[]) => void)[]>(),
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void {
    ipcMain.handlers.set(channel, listener);
  },
  on(channel: string, listener: (event: unknown, ...args: unknown[]) => void): void {
    ipcMain.listeners.set(channel, [...(ipcMain.listeners.get(channel) ?? []), listener]);
  },
};
type FileAnswer = string | { error: number };
/** Electron's `protocol`: what answers for each scheme, so a test asks for an address as a page would */
export const protocol = {
  schemes: new Map<string, (request: Request) => Response | Promise<Response>>(),
  files: new Map<string, (request: { url: string }, answer: (file: FileAnswer) => void) => void>(),
  handle(scheme: string, answer: (request: Request) => Response | Promise<Response>): void {
    protocol.schemes.set(scheme, answer);
  },
  registerFileProtocol(scheme: string, answer: (request: { url: string }, answer: (file: FileAnswer) => void) => void): void {
    protocol.files.set(scheme, answer);
  },
};
/** Electron's `net`, as far as the main process reads files of its own with it */
export const net = {
  fetch: async (address: string) => new Response(new Uint8Array(await readFile(fileURLToPath(address)))),
};
/** What this process put on the clipboard, in order, so a test reads the write rather than the call */
export const clipboard = {
  written: [] as string[],
  /** What the clipboard holds now: what a write put there, or what a test set as if a person copied it */
  current: '',
  readText(): string {
    return clipboard.current;
  },
  writeText(text: string): void {
    clipboard.written.push(text);
    clipboard.current = text;
  },
};
/** What this process asked the OS to open, so a test reads the decision rather than the call */
export const shell = {
  showItemInFolder: () => {},
  opened: [] as string[],
  openExternal(url: string): Promise<void> {
    shell.opened.push(url);
    return Promise.resolve();
  },
  openPath(filePath: string): Promise<string> {
    shell.opened.push(filePath);
    return Promise.resolve('');
  },
  /** What this process put in the system's trash */
  trashed: [] as string[],
  trashItem(filePath: string): Promise<void> {
    shell.trashed.push(filePath);
    return Promise.resolve();
  },
};
/** What this process showed as a system notification, so a test reads the shown notification rather than the call */
export const notifications = {
  shown: [] as Array<{ title: string; body: string }>,
  /** Those that are still there. A test clicks one: `emit('click')` */
  left: [] as Notification[],
  supported: true,
};
/** Electron's `Notification`, which is there until it is closed */
export class Notification extends EventEmitter {
  static isSupported(): boolean {
    return notifications.supported;
  }
  readonly title: string;
  readonly body: string;
  constructor({ title, body }: { title: string; body: string }) {
    super();
    this.title = title;
    this.body = body;
  }
  show(): void {
    notifications.shown.push({ title: this.title, body: this.body });
    notifications.left.push(this);
  }
  close(): void {
    notifications.left.splice(notifications.left.indexOf(this), 1);
  }
}
/** Electron's `dialog`, as far as the main process's modules use it. A test stands an answer in with `vi.spyOn`. */
export const dialog = {
  showMessageBox(_parent: unknown, _options: unknown): Promise<{ response: number; checkboxChecked: boolean }> {
    return Promise.resolve({ response: 0, checkboxChecked: false });
  },
  showOpenDialog(_parent: unknown, _options: unknown): Promise<{ canceled: boolean; filePaths: string[] }> {
    return Promise.resolve({ canceled: true, filePaths: [] });
  },
};
/** Electron's `BrowserWindow`: the windows a case has open (`openAppWindow`, `app-window.ts`) */
export const BrowserWindow = {
  open: [] as { webContents: object }[],
  /** The one the person is in, if they are in the app at all */
  focused: null as object | null,
  getFocusedWindow: () => BrowserWindow.focused,
  /** The window whose page this is, or the one a view is `within`, which Electron answers with too */
  fromWebContents(contents: { within?: object }): object | null {
    return BrowserWindow.open.find((window) => window.webContents === contents || window === contents.within) ?? null;
  },
  getAllWindows: () => [...BrowserWindow.open],
};
type PermissionRequest = (contents: unknown, permission: string, answer: (granted: boolean) => void) => void;
type PermissionCheck = (contents: unknown, permission: string) => boolean;
/** A session. Electron grants a permission it was given no handler for. */
class SessionStub extends EventEmitter {
  userAgent = 'Mozilla/5.0 (Macintosh) Chrome/140.0 apack/0.4.0 Electron/44.9.3 Safari/537.36';
  getUserAgent = () => this.userAgent;
  setUserAgent(userAgent: string): void {
    this.userAgent = userAgent;
  }
  /** What was cleared of all that it keeps */
  cleared: string[] = [];
  async clearStorageData({ storages }: { storages: string[] }): Promise<void> {
    this.cleared.push(...storages);
  }
  async clearCache(): Promise<void> {
    this.cleared.push('cache');
  }
  #request: PermissionRequest = (_contents, _permission, answer) => answer(true);
  #check: PermissionCheck = () => true;
  setPermissionRequestHandler(handler: PermissionRequest): void {
    this.#request = handler;
  }
  setPermissionCheckHandler(handler: PermissionCheck): void {
    this.#check = handler;
  }
  /** What a page is told when it asks, and what Chromium is told when it looks without asking */
  permits(permission: string): { asked: boolean; checked: boolean } {
    let asked: boolean | undefined;
    this.#request(null, permission, (granted) => {
      asked = granted;
    });
    return { asked: asked!, checked: this.#check(null, permission) };
  }
}
/** Electron's `session`: the one of the app's own pages, and one per partition */
export const session = {
  defaultSession: new SessionStub(),
  partitions: new Map<string, SessionStub>(),
  fromPartition(name: string): SessionStub {
    let partition = session.partitions.get(name);
    if (!partition) session.partitions.set(name, (partition = new SessionStub()));
    return partition;
  },
};
/**
 * The page of a view. A test is the site and the system around it: it emits what Electron says of the page, and reads
 * where the page was sent.
 */
class ViewedPage extends EventEmitter {
  loaded: string[] = [];
  /** What was done to it, in order */
  done: unknown[][] = [];
  isMuted = false;
  zoom = 1;
  hasKeyboard = false;
  isClosed = false;
  opens?: (details: { url: string }) => { action: string };
  readonly navigationHistory = {
    canGoBack: () => this.loaded.length > 1,
    canGoForward: () => false,
    goBack: () => void this.done.push(['back']),
    goForward: () => void this.done.push(['forward']),
  };
  async loadURL(url: string): Promise<void> {
    this.loaded.push(url);
  }
  reload = () => void this.done.push(['reload']);
  stop = () => void this.done.push(['stop']);
  findInPage = (...asked: unknown[]) => void this.done.push(['find', ...asked]);
  stopFindInPage = () => void this.done.push(['find no more']);
  setAudioMuted(muted: boolean): void {
    this.isMuted = muted;
  }
  setZoomFactor(zoom: number): void {
    this.zoom = zoom;
  }
  getZoomFactor = () => this.zoom;
  setWindowOpenHandler(opens: (details: { url: string }) => { action: string }): void {
    this.opens = opens;
  }
  isFocused = () => this.hasKeyboard;
  focus(): void {
    this.hasKeyboard = true;
  }
  isDestroyed = () => this.isClosed;
  close(): void {
    if (this.isClosed) return;
    this.isClosed = true;
    this.emit('destroyed');
  }
}
/** Electron's `WebContentsView` */
export class WebContentsView {
  readonly webContents = new ViewedPage();
  isVisible = true;
  bounds?: object;
  setVisible(visible: boolean): void {
    this.isVisible = visible;
    // A view that is hidden loses the keyboard to nobody in particular
    if (!visible) this.webContents.hasKeyboard = false;
  }
  setBounds(bounds: object): void {
    this.bounds = bounds;
  }
}
/** Electron's `powerMonitor`: records suspend/resume listeners so tests can drive OS sleep transitions. */
export const powerMonitor = {
  listeners: new Map<string, Set<() => void>>(),
  on(event: string, listener: () => void): void {
    let set = powerMonitor.listeners.get(event);
    if (!set) powerMonitor.listeners.set(event, (set = new Set()));
    set.add(listener);
  },
  emit(event: string): void {
    for (const listener of powerMonitor.listeners.get(event) ?? []) listener();
  },
};
/** Electron's `nativeTheme`: the theme of the machine, which a test sets and then says was `updated` */
export const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColors: true });
/** Electron's `utilityProcess`: stubbed so main-process unit tests can import `ApiServer` without Electron. */
export const utilityProcess = {
  fork: (): never => {
    throw new Error('utilityProcess.fork is not implemented in electron-stub');
  },
};
/** Electron's `MessageChannelMain`: stubbed so main-process unit tests can import `PortBroker` without Electron. */
export class MessageChannelMain {
  readonly port1 = { close: () => {} };
  readonly port2 = { close: () => {} };
}
