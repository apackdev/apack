import { shallowReactive } from 'vue';
// oxlint-disable-next-line apack/terminal-view -- this is that module
import type {
  BrokerSessionSource,
  CommandRecord as Command,
  CursorShape,
  Detector,
  Font,
  GridSize,
  ImageCache,
  LinkPreview,
  TerminalClient,
  TerminalView,
  Theme,
  ViewportHint,
} from '@apackdev/terminal-view';
import { hostClock, onHostDispose, sessionNumber, terminalViews, type TerminalViewStream } from '@apackdev/sdk/fe';
import { primaryModifierIsMeta, shortcutOf, type Shortcut } from '@apackdev/sdk/utils/pure';
import type { TerminalInfo } from '../features/terminal/state.ts';
import { currentTheme, onThemeChange } from '@apackdev/ui/theme';
import { TERMINAL_COLORS } from './terminal-colors.ts';

/** A command the shell marked, as the view holds it: a host lists them without importing the view */
export type { Command };

/** The command whose output is the last there is to copy: one that still runs has printed only a part of its own */
export const lastWithOutput = (commands: readonly Command[]): Command | undefined =>
  commands.findLast(({ outcome, outputLine }) => outcome.kind !== 'running' && outputLine !== null);

/**
 * **The feature's seam to what draws its terminals.** Every view the code surface has is here, and this is
 * the only module that imports `@apackdev/terminal-view` at all — the hosts that show a terminal hold a
 * `TerminalAttachment` and a container, which is the whole of their reach into one.
 *
 * **A window interprets nothing.** The terminal's broker reads what a program writes and keeps its screen
 * and history; a view here is sent the rows that changed and paints them, and sends keys and the pointer
 * back to be encoded where the terminal's modes are known. So there is no emulator in a window, no copy of
 * the scrollback to keep in step, and nothing a window can get wrong about what a program meant.
 *
 * One connection to the broker carries every terminal this window shows (`terminalViews`,
 * `@apackdev/sdk/fe`). A view is made for a terminal's session and outlives the hosts that show it: a host
 * mounts it into its container and unmounts it on the way out, and while no host has it mounted the broker
 * sends it nothing at all.
 */

type Drawing = typeof import('@apackdev/terminal-view');
let drawing: Drawing | undefined;
let loading: Promise<Drawing> | undefined;

/**
 * Loads what draws a terminal, which the pool does for the first one it is asked for: the pool itself is in
 * the window from its start, since the surface describes every terminal to it. A page that failed to load it
 * has no second try, as a browser keeps a module that failed.
 */
export function loadDrawing(): Promise<Drawing> {
  // oxlint-disable-next-line apack/terminal-view -- this is that module
  loading ??= import('@apackdev/terminal-view').then((loaded) => (drawing = loaded));
  return loading;
}

/**
 * How long a fit has to settle before the pty is told.
 *
 * **A coalescing window, not a deadline** — nothing fails when it elapses, and nothing waits on it. What it
 * bounds is how often the *other* end hears, and the other end is a pty whose every resize sends `SIGWINCH`
 * to whatever is running in it. One frame of a drag is 16ms, so this is a handful of frames: short enough
 * that releasing the mouse feels immediate, long enough that a drag is one resize rather than the two dozen
 * it observes.
 */
export const RESIZE_SETTLE_MS = 100;

/** The strip beside the rows where each command's start is marked, in pixels */
const COMMAND_GUTTER = 8;

/** What finds words in a terminal. Off a Mac, Ctrl+F alone is the shell's */
export const FIND_SHORTCUT: Shortcut = primaryModifierIsMeta() ? 'cmd+f' : 'cmd+shift+f';

/**
 * A link a program printed, detected or declared with a hyperlink sequence, opened by the main process under the
 * terminal's own policy (`shell:open-terminal-link`). Not the in-app browser: the policy refuses what the browser would
 * take, and a refusal is the main process's to log.
 */
function openProgramLink(url: string): void {
  void window.electronAPI?.shell.openTerminalLink(url).catch(() => false);
}

/**
 * `named` against `cwd` where it is not already a path from the root, with `.` and `..` taken out.
 *
 * **In the shape `cwd` is in**, which is the shell's own: a directory with a drive letter or a UNC host is
 * a Windows one, where either slash separates and the answer is written with backslashes.
 */
export function resolvePath(cwd: string, named: string): string {
  const drive = (path: string) => /^(?:[A-Za-z]:|[\\/]{2}[^\\/]+[\\/]+[^\\/]+)/.exec(path)?.[0];
  const windows = drive(cwd) !== undefined || drive(named) !== undefined;
  if (!windows) {
    const joined = named.startsWith('/') ? named : `${cwd}/${named}`;
    return `/${withoutDots(joined.split('/')).join('/')}`;
  }
  // From its own root, from the root of the directory's drive, or from the directory
  const root = drive(named) ?? drive(cwd) ?? '';
  const rest = drive(named) !== undefined ? named.slice(root.length) : /^[\\/]/.test(named) ? named : `${cwd.slice(root.length)}\\${named}`;
  return `${root}\\${withoutDots(rest.split(/[\\/]/)).join('\\')}`;
}

function withoutDots(parts: readonly string[]): string[] {
  const kept: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') kept.pop();
    else kept.push(part);
  }
  return kept;
}

const FONT: Font = { family: 'JetBrains Mono, Cascadia Code, Fira Code, Menlo, monospace', size: 14 };

/** How small a recording may be drawn. Smaller letters nobody reads, so what has no room at this size is cut off */
const SMALLEST_SIZE = 6;

/** The font in which all of `grid` has room, which is the terminals' own where that does */
function fontToShow(grid: GridSize, room: HTMLElement, { measure }: Drawing): Font {
  const context = document.createElement('canvas').getContext('2d')!;
  const hasRoom = (font: Font) => {
    const { cellWidth, cellHeight } = measure(context, font, window.devicePixelRatio);
    return grid.cols * cellWidth <= room.clientWidth - COMMAND_GUTTER && grid.rows * cellHeight <= room.clientHeight;
  };
  let font = FONT;
  while (font.size > SMALLEST_SIZE && !hasRoom(font)) font = { ...font, size: font.size - 0.5 };
  return font;
}

/** The colors a terminal is drawn in, in the window's theme */
function terminalTheme({ xtermPalette }: Drawing): Theme {
  const { ansi, ...colors } = TERMINAL_COLORS[currentTheme()];
  return { ...colors, palette: xtermPalette(ansi) };
}

/**
 * Has the broker hear at once that a view shows a session, hides it or has the keyboard, and a size that goes on changing
 * once it has settled (`RESIZE_SETTLE_MS`): a view tells one for every frame of a drag.
 */
function settleSizes(source: BrokerSessionSource): void {
  const tell = source.sendViewportHint.bind(source);
  let told: ViewportHint | undefined;
  let latest: ViewportHint | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const hint = (next: ViewportHint) => {
    clearTimeout(settling);
    told = next;
    latest = undefined;
    settling = setTimeout(() => {
      settling = undefined;
      if (latest) hint(latest);
    }, RESIZE_SETTLE_MS);
    tell(next);
  };
  source.sendViewportHint = (next) => {
    if (settling !== undefined && told?.visible === next.visible && told.focused === next.focused) latest = next;
    else hint(next);
  };
}

/** Tells each new size of what a view is sent, before the view draws the first of it */
function onSize(source: BrokerSessionSource, changed: (size: GridSize) => void): void {
  const subscribe = source.subscribe.bind(source);
  let last: GridSize | undefined;
  source.subscribe = (sink, options) =>
    subscribe(
      {
        ...sink,
        onFrame(frame) {
          if (frame.size.cols !== last?.cols || frame.size.rows !== last.rows) changed((last = frame.size));
          sink.onFrame(frame);
        },
      },
      options,
    );
}

/**
 * A path a program printed, with the line it names where it names one: `src/view.ts:42`, `./a/b.rs:7:3`.
 *
 * **Opened by the app, which decides what a path is relative to.** What a view finds is the text; whether
 * it names a file, and where, is the host's to work out from where the terminal's shell is.
 */
const paths: Detector = {
  kind: 'path',
  find(text) {
    const found: Array<{ start: number; end: number }> = [];
    for (const match of text.matchAll(/(?:\.{0,2}\/)?(?:[\w.@-]+\/)*[\w.@-]+\.[A-Za-z][\w]{0,7}(?::\d+(?::\d+)?)?/g)) {
      // A bare word with a dot in it is a version or a sentence, not a file: it needs a directory or a line
      if (!match[0].includes('/') && !/:\d+/.test(match[0])) continue;
      found.push({ start: match.index, end: match.index + match[0].length });
    }
    return found;
  },
};

/**
 * What a view is made with that the window's settings decide. A view takes these at construction, and a drawn view is
 * given a change through its setter (`setViewSettings`).
 */
export interface ViewSettings {
  /** The cursor drawn while the terminal does not have the keyboard */
  readonly cursorInactive: CursorShape;
  /** Which links show where they open when the pointer is over them */
  readonly linkPreview: LinkPreview;
}

/**
 * The view settings that the terminals' settings give. A value that is unset, or not one the view knows, is the default:
 * a hollow inactive cursor, and the links a program declared. Whether the cursor blinks is not among them: a view
 * draws the blink its session says, which the backend sets from the same settings (`arrangeCursor`).
 */
export function viewSettingsOf(settings: { cursorInactiveStyle?: string; linkPreview?: string } | undefined): ViewSettings {
  const inactive = settings?.cursorInactiveStyle;
  const preview = settings?.linkPreview;
  return {
    cursorInactive: inactive === 'block' || inactive === 'bar' || inactive === 'underline' || inactive === 'hollow' ? inactive : 'hollow',
    linkPreview: preview === 'off' || preview === 'osc8' || preview === 'all' ? preview : 'osc8',
  };
}

/** What is looked for in a terminal */
export interface Sought {
  readonly text: string;
  readonly matchCase: boolean;
}

/** What happened to a terminal, or didn't happen in it, that the person has to be told of once */
export type TerminalNews =
  /** Another shell is in the place of the one that was here */
  | { readonly kind: 'restarted'; readonly pid: number | null }
  /** What was to be pasted isn't in it */
  | { readonly kind: 'not-pasted'; readonly why: 'too-large' | 'clipboard-unread' | 'not-taken' };

/**
 * What there is to show of a terminal beside its rows. It is kept with the terminal and is reactive, so a host that is
 * mounted later shows what the one before it did, and none has to be told how things stand.
 */
export interface ShownTerminal {
  /** Whether it goes on with its output, as it does until somebody scrolls back */
  following: boolean;
  hasSelection: boolean;
  /** The commands the shell has marked, oldest first */
  commands: readonly Command[];
  /** Those whose output is folded away, by id: a view that is made again folds them again */
  folded: ReadonlySet<number>;
  /** What is looked for in it, while its find bar is open. A view that is made again looks for it again */
  finding: Sought | null;
  /**
   * Which of how many places is marked, the newest being the first, and whether there may be more: a view holds so many, and a
   * long history isn't looked through to its start. Not there until it is known
   */
  found: { readonly current: number; readonly total: number; readonly more: boolean } | undefined;
  /** Why it isn't drawn as it is now: its connection ended and wasn't made again (`lost`), or what draws terminals didn't load */
  undrawn: 'disconnected' | 'not-loaded' | null;
  /** The last that happened to it. The next key that is pressed in it ends that: whoever goes on working in it has seen it */
  news: TerminalNews | null;
}

interface PoolEntry {
  terminalId: string;
  /** The terminal as it was last described, which is what its view is drawn again from */
  info: TerminalInfo;
  /** What a terminal printed before, with no shell in it. It has the size that the terminal had, whatever its room here */
  readonly isRecording: boolean;
  /** The session to draw. A restart puts a new one under the terminal */
  session: string | undefined;
  /** The last time a broker was asked for that session: what it answers is drawn, and an older answer is not */
  opening: Promise<BrokerSessionSource> | null;
  view: TerminalView | null;
  /** What the view is drawn from, which is not the view's to end */
  source: BrokerSessionSource | null;
  attachedContainer: HTMLElement | null;
  /** What the host showing this terminal asked to hear. Replaced by each host that attaches */
  handlers: TerminalAttachmentHandlers;
  shown: ShownTerminal;
}

/**
 * What a host that is drawing a terminal can do to it. **Nothing of the view crosses this line**: a host
 * holds one of these and a container, which is the whole of its reach into the terminal.
 *
 * It owns what belongs to *this* host, so a host ends by releasing it. A host that has been taken over from
 * has already released, and a released attachment detaches nothing.
 */
export interface TerminalAttachment {
  readonly terminalId: string;
  /** Copies what the user has selected. Answers whether there was anything to copy */
  copy(): Promise<boolean>;
  selectAll(): void;
  /**
   * Pastes into the program, which is told it is a paste where it asked to be. Text that could run a
   * command is shown to the person first and sent only if they say so. One that can't be sent is said (`ShownTerminal.news`).
   */
  paste(text: string): void;
  /** Pastes what is on the clipboard, in the same way */
  pasteClipboard(): Promise<void>;
  /** Clears the screen the way the keyboard does, by asking the program to */
  clear(): void;
  /** Looks for a text in the terminal and its history, and marks where it is (`ShownTerminal`). Nothing to look for ends it */
  find(sought: Sought | null): void;
  /** Marks the next place where it was found, which is older, or the one before */
  stepTo(to: 'next' | 'previous'): void;
  /** Copies what the last finished command printed (`lastWithOutput`), answering whether there was one */
  copyLastOutput(): Promise<boolean>;
  /** Copies what one command printed, answering whether there was any to copy */
  copyCommand(command: Command): Promise<boolean>;
  /**
   * Types a command's text into the shell and presses Enter, as the person would: it runs again. The shell is the one that
   * decides what that means, which for a command with effects is the person's to choose here.
   */
  rerun(text: string): void;
  /** Folds a command's output away, or shows it again: its header is one row where the output starts */
  setFolded(command: Command, folded: boolean): void;
  /** Only where the user asked for it: an attach is not a request */
  focus(): void;
  /**
   * Measure the terminal against its host now, rather than waiting for the size observer.
   *
   * The observer covers every resize on its own; this is for a host that is *driving* one frame by frame —
   * the panel's list divider being dragged — where waiting a layout pass behind the drag is visible.
   */
  refit(): void;
  /** Follow the output again, from wherever the user had scrolled back to */
  followOutput(): void;
  /** Tries once more to draw a terminal that couldn't be (`ShownTerminal.undrawn`) */
  reconnect(): void;
  /** The person has read what happened to it (`ShownTerminal.news`) */
  dismissNews(): void;
  /** This host is done. Idempotent, and a no-op once another host has taken the terminal over */
  release(): void;
}

/** What happens in a terminal that its host has to act on. How the terminal is, a host reads (`ShownTerminal`) */
export interface TerminalAttachmentHandlers {
  /** A path a program printed was clicked: the file it names, and where in it when the program said */
  onOpenPath?(path: string, at: { line: number; column: number } | undefined): void;
  /** The keys that find words were pressed in it (`FIND_SHORTCUT`) */
  onFind?(): void;
  /** A text is about to be pasted that could run a command: answers whether the person said that it may be */
  onPaste?(text: string): Promise<boolean>;
}

/** The session a terminal is drawn from while its shell runs. One that ended is not drawn again: its last screen stays */
const running = ({ session, exited }: TerminalInfo): string | undefined => (exited ? undefined : session);

/** Whether what is typed goes to the terminal. Its find bar and its menu are its host's, and not in its view */
const hasKeys = ({ view }: PoolEntry): boolean => view?.element.contains(document.activeElement) ?? false;

/** One connection to a broker: the bytes, what speaks the broker's protocol over them, and whether it ever answered */
interface BrokerConnection {
  stream: TerminalViewStream;
  client: Promise<TerminalClient>;
  heard: boolean;
}

class TerminalPool {
  private entries = new Map<string, PoolEntry>();
  /** Whether a selection is copied as the pointer is let go: set from the feature's setting, and given to every view made */
  private copyOnSelect = false;
  /** The settings views are made with: the cursor when unfocused and its blink, and which links show a preview */
  private viewSettings: ViewSettings = viewSettingsOf(undefined);

  /** Changes the copy-on-release setting of every view, now and as each is made. It follows the feature's setting. */
  setCopyOnSelect(on: boolean): void {
    this.copyOnSelect = on;
    for (const entry of this.entries.values()) entry.view?.setCopyOnSelect(on);
  }

  /**
   * Gives every view the settings they are made with. A view already drawn takes a changed setting through its setter,
   * so it keeps its element, selection and scroll position; a view that is not drawn takes them as it is made.
   */
  setViewSettings(next: ViewSettings): void {
    const current = this.viewSettings;
    if (next.cursorInactive === current.cursorInactive && next.linkPreview === current.linkPreview) return;
    this.viewSettings = next;
    for (const entry of this.entries.values()) {
      const view = entry.view;
      if (!view) continue;
      if (next.cursorInactive !== current.cursorInactive) view.setCursorInactive(next.cursorInactive);
      if (next.linkPreview !== current.linkPreview) view.setLinkPreview(next.linkPreview);
    }
  }
  /**
   * Every terminal as the surface last described it (`describe`), which is what a host mounted with an
   * older description is drawn from
   */
  private latest = new Map<string, TerminalInfo>();
  /** The brokers a connection has been made again to since anything last said to try: `lost` tries once */
  private retried = new Set<string>();
  /** The terminal that has the keys as soon as it is on the screen and drawn, whichever host shows it then */
  private toFocus: string | null = null;
  /** Counts what a person asks the keys for, and each press after that somewhere else: what was asked before it is over */
  private asked = 0;
  /** By broker: `''` for the app's own, and a target's key for one somewhere else */
  private connections = new Map<string, BrokerConnection>();
  /** Unregisters this pool's renderer teardown hook once all views are gone. */
  private unregisterDispose: (() => void) | null = null;
  /** Stops redrawing the views as the window changes theme, once all views are gone. */
  private unfollowTheme: (() => void) | null = null;
  /** The pictures of every view, so that the memory they take is bounded once and not for each terminal */
  private images: ImageCache | null = null;

  /**
   * This window's client of the broker a terminal's session is on: the app's own, or the one a
   * target's key names. One for each broker, however many of its sessions are drawn.
   */
  private client(target: string | undefined, { TerminalClient }: Drawing): Promise<TerminalClient> {
    const key = target ?? '';
    const open = this.connections.get(key);
    if (open) return open.client;
    const stream = terminalViews(target);
    const connection: BrokerConnection = { stream, client: TerminalClient.connect(stream), heard: false };
    this.connections.set(key, connection);
    stream.onData(() => {
      connection.heard = true;
    });
    // Over either way: the socket went, or the client closed it because what arrived was not the protocol
    stream.onClose(() => this.lost(key, connection));
    return connection.client;
  }

  /**
   * A connection ended that nothing here closed, taking the frames of every terminal drawn over it.
   *
   * **A connection that worked is made again, once.** A terminal's session does not end because a window's
   * socket did — the window slept, a target's `ssh` dropped — so its view is drawn again over a new one.
   * Once, because a peer that answers and then leaves every time would otherwise be asked for ever, and
   * for a target each ask runs a command: the next try waits for a person to show the terminal again or
   * for the surface to describe it. A connection that never answered is not tried again at all.
   */
  private lost(key: string, connection: BrokerConnection): void {
    if (this.connections.get(key) !== connection) return;
    this.connections.delete(key);
    connection.stream.close();
    const again = connection.heard && !this.retried.has(key);
    if (again) this.retried.add(key);
    for (const entry of this.entries.values()) {
      if (running(entry.info) === undefined || (entry.info.target?.key ?? '') !== key) continue;
      if (again) this.draw(entry, entry.info);
      else entry.shown.undrawn = 'disconnected';
    }
  }

  /** Draws an entry again that could not be, because something has said to try */
  private reach(entry: PoolEntry): void {
    if (!entry.shown.undrawn) return;
    this.retried.delete(entry.info.target?.key ?? '');
    this.draw(entry, entry.info);
  }

  /**
   * The surface's word on one terminal: whatever changed about it — a new shell under it, its shell
   * ending, its directory, whether it is kept. Everything the pool knows of a terminal comes through
   * here or `syncProcesses`.
   */
  describe(info: TerminalInfo): void {
    this.latest.set(info.id, info);
    const entry = this.entries.get(info.id);
    if (entry) this.follow(entry, info);
  }

  /**
   * What the backend now says of every terminal. A terminal keeps its id across a backend restart but not
   * always its shell, so this is where an entry learns the one under it was replaced.
   */
  syncProcesses(infos: readonly TerminalInfo[]): void {
    this.latest = new Map(infos.map((info) => [info.id, info]));
    for (const info of infos) {
      const entry = this.entries.get(info.id);
      if (entry) this.follow(entry, info);
    }
  }

  /** Makes the entry draw the session the terminal has now, saying so when it is not the one it was drawing */
  private follow(entry: PoolEntry, info: TerminalInfo): void {
    entry.info = info;
    // **A shell that ended leaves its screen.** The terminal is kept so what the shell last said can be
    // read, and its view is what holds that: it goes when a new shell is drawn or the terminal does
    const session = running(info);
    if (session === undefined) return;
    if (session === entry.session) {
      // Described again with the shell it had: worth one more try at a connection that could not be made
      this.reach(entry);
      return;
    }
    const replaced = entry.session !== undefined;
    // A command's number is its session's own
    entry.shown.folded = new Set();
    this.draw(entry, info);
    entry.shown.news = replaced ? { kind: 'restarted', pid: info.pid } : null;
  }

  /** Draws what came to be shown while what draws it was loading, or says of it that it can't be */
  private async drawOnceLoaded(): Promise<void> {
    const loaded = await loadDrawing().then(
      () => true,
      () => false,
    );
    for (const entry of this.entries.values()) {
      if (entry.session === undefined || entry.opening) continue;
      if (loaded) this.draw(entry, entry.info);
      else entry.shown.undrawn = 'not-loaded';
    }
  }

  /** Draws the session `info` names, once its broker has answered: what is on the screen stays there until then */
  private draw(entry: PoolEntry, info: TerminalInfo): void {
    const session = running(info);
    entry.info = info;
    entry.session = session;
    entry.shown.undrawn = null;
    if (session === undefined) return;
    if (!drawing) {
      void this.drawOnceLoaded();
      return;
    }
    const drawnBy = drawing;
    const opening = this.client(info.target?.key, drawnBy).then((client) => client.attachSession(sessionNumber(session)));
    entry.opening = opening;
    opening.then(
      (source) => {
        if (entry.opening === opening) this.show(entry, source, drawnBy);
        else source.dispose();
      },
      // Its connection ended, which `lost` hears of, or its session did, which the surface tells
      () => {},
    );
  }

  /** Puts a view of `source` in the place of the one the entry has */
  private show(entry: PoolEntry, source: BrokerSessionSource, drawnBy: Drawing): void {
    // Whoever types in the one that goes types on in the one that comes
    const isTypedIn = hasKeys(entry);
    this.undraw(entry);
    settleSizes(source);
    this.images ??= new drawnBy.ImageCache();
    const clock = hostClock();
    // All of a recording is drawn, in smaller letters where that takes them: of more rows than it has room for a view cuts off
    // the newest, and what stands under a recording takes some of the room that its terminal had
    let recorded: GridSize | undefined;
    const showWhole = () => {
      if (recorded && entry.attachedContainer) view.setFont(fontToShow(recorded, entry.attachedContainer, drawnBy));
    };
    if (entry.isRecording) {
      onSize(source, (size) => {
        recorded = size;
        showWhole();
      });
    }
    // On a 2D canvas, which is what a view draws on by itself. The package can draw with WebGL too, and both keep up with the
    // display (2026-12-24, a screen painted anew all the time): that one takes 12 % of the window's time where this one takes
    // 19 %, and 100 MB more of its memory. But a page may hold few WebGL contexts at a time, and a view is kept for as long as
    // its terminal is: with 21 terminals the first ones had lost theirs, and were drawn in lighter letters than the others.
    const view: TerminalView = new drawnBy.TerminalView(source, {
      font: FONT,
      theme: terminalTheme(drawnBy),
      onFit: showWhole,
      imageCache: this.images,
      // A path is opened as a file on this machine, which a path printed on another machine does not name
      detectors: entry.info.target ? [] : [paths],
      // Where each command began, coloured by how it ended
      gutter: COMMAND_GUTTER,
      ...(clock && { clock }),
      onKey: (event) => this.shortcut(entry, event),
      onFollowingChange: (following) => {
        entry.shown.following = following;
      },
      onSelectionChange: (selected) => {
        entry.shown.hasSelection = selected;
      },
      // Output goes on to change where it is found. The end of a search says so too, with nothing found
      onFound: (found) => {
        if (entry.shown.finding?.text) entry.shown.found = found;
      },
      // A URL from a terminal is whatever a program printed, so it goes through the app's own policy for
      // what may be opened; a path is the feature's to resolve against where the shell is
      onLink: (link) => {
        if (link.kind === 'path') this.openPath(entry, link.target);
        else openProgramLink(link.target);
      },
      // Nothing is pasted that nobody could be asked about
      confirmPaste: async (text) => (await entry.handlers.onPaste?.(text)) ?? false,
      onPasteError: (error) => this.notPasted(entry, error),
      copyOnSelect: this.copyOnSelect,
      cursorInactive: this.viewSettings.cursorInactive,
      linkPreview: this.viewSettings.linkPreview,
      onCommands: (commands) => {
        this.applyFolds(entry);
        // The view goes on writing in the list it hands over
        entry.shown.commands = [...commands];
      },
    });
    view.element.dataset.apackTerminal = entry.terminalId;
    entry.source = source;
    entry.view = view;
    this.unregisterDispose ??= onHostDispose(() => this.disposeAll());
    this.unfollowTheme ??= onThemeChange(() => {
      const theme = terminalTheme(drawnBy);
      for (const drawn of this.entries.values()) drawn.view?.setTheme(theme);
    });
    // It begins at the end of its output, wherever the one before was scrolled to
    Object.assign(entry.shown, {
      following: true,
      hasSelection: false,
      commands: view.commands,
      found: undefined,
    } satisfies Partial<ShownTerminal>);
    if (entry.attachedContainer) view.mount(entry.attachedContainer);
    if (isTypedIn) view.focus();
    this.giveKeys(entry);
    if (entry.shown.finding) void this.look(entry);
  }

  private undraw(entry: PoolEntry): void {
    entry.view?.dispose();
    entry.source?.dispose();
    entry.view = null;
    entry.source = null;
  }

  /**
   * Notes that a person wants to type in a terminal that is still to be made. `focus` is told what this answers once there is
   * one, and gives it no keys where they have pressed somewhere else since, or gone to another
   */
  askForKeys(): number {
    // Before what is pressed hears of it, which may ask anew
    globalThis.window?.addEventListener('pointerdown', this.pressed, { capture: true });
    return (this.asked += 1);
  }

  /**
   * Gives a terminal the keys, for a person who goes to it: at once where it is on the screen, else as it comes there. One whose
   * shell has gone may never be drawn, and is waited for only while another one starts in it
   */
  focus(terminalId: string, { asked = this.askForKeys(), isStarting = false }: { asked?: number; isStarting?: boolean } = {}): void {
    if (asked !== this.asked) return;
    const entry = this.entries.get(terminalId);
    const isGone = entry !== undefined && entry.session === undefined && !isStarting;
    this.toFocus = isGone ? null : terminalId;
    if (entry) this.giveKeys(entry);
  }

  private giveKeys(entry: PoolEntry): void {
    if (this.toFocus !== entry.terminalId || !entry.attachedContainer || !entry.view) return;
    this.toFocus = null;
    entry.view.focus();
  }

  /** Somebody who presses elsewhere means to go on there. A press where the terminal is to be drawn asks for it once more */
  private readonly pressed = ({ target }: Event): void => {
    const place = this.toFocus === null ? null : this.entries.get(this.toFocus)?.attachedContainer;
    if (target instanceof Node && place?.contains(target)) return;
    this.asked += 1;
    this.toFocus = null;
  };

  /**
   * Folds the output of each command the entry has folded, where the view has its position. A command whose output has no
   * end yet is not folded: its output is still arriving.
   */
  private applyFolds(entry: PoolEntry): void {
    if (!entry.view) return;
    const folds = entry.view.commands
      .filter(
        ({ id, outputLine, endLine }) => entry.shown.folded.has(id) && outputLine !== null && endLine !== null && endLine - 1 > outputLine,
      )
      .map(({ outputLine, endLine }) => ({ first: outputLine!, last: endLine! - 1 }))
      .sort((a, b) => a.first - b.first);
    // The view refuses overlapping folds by throwing, and that throw would surface inside the shell's command callback.
    // Two commands cannot share output rows, so an overlap is a stale position: the earlier fold is kept and the later dropped.
    const kept: { first: number; last: number }[] = [];
    for (const fold of folds) {
      if (kept.length > 0 && fold.first <= kept[kept.length - 1]!.last) continue;
      kept.push(fold);
    }
    entry.view.setFolds(kept);
  }

  /**
   * A path a program printed, as the file it names: without the line and column a compiler puts after
   * it, and against the directory the shell is in when it is not a path from the root.
   */
  private openPath(entry: PoolEntry, target: string): void {
    const [, named = target, line, column] = /^(.*?)(?::(\d+)(?::(\d+))?)?$/.exec(target) ?? [];
    entry.handlers.onOpenPath?.(
      resolvePath(entry.info.cwd, named),
      line === undefined ? undefined : { line: Math.max(1, Number(line)), column: Math.max(1, Number(column ?? 1)) },
    );
  }

  /** The keys that are the app's rather than the program's */
  private shortcut(entry: PoolEntry, event: KeyboardEvent): boolean {
    if (event.type !== 'keydown') return false;
    entry.shown.news = null;
    if (shortcutOf(event) !== FIND_SHORTCUT) return false;
    entry.handlers.onFind?.();
    return true;
  }

  private async paste(entry: PoolEntry, text: string): Promise<void> {
    try {
      if (!entry.view) throw new Error('Nothing draws the terminal yet');
      await entry.view.paste(text);
    } catch (error) {
      this.notPasted(entry, error);
    }
  }

  /** What was pasted didn't reach the program, by a key or from the menu: its connection has gone, or it is more than fits in one message */
  private notPasted(entry: PoolEntry, error: unknown): void {
    const isTooLarge = drawing !== undefined && error instanceof drawing.WireError && error.kind === 'LimitExceeded';
    entry.shown.news = { kind: 'not-pasted', why: isTooLarge ? 'too-large' : 'not-taken' };
  }

  private async pasteClipboard(entry: PoolEntry): Promise<void> {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      entry.shown.news = { kind: 'not-pasted', why: 'clipboard-unread' };
      return;
    }
    if (text) await this.paste(entry, text);
  }

  /**
   * Has the view look for what is sought, and says where it is once it has: of what output changes after that the view tells
   * (`onFound`). It asks the session and not the rows this window holds, which are the ones it has been shown, so what is in
   * the history that nobody has scrolled to is found too.
   */
  private async look(entry: PoolEntry): Promise<void> {
    const { view, shown } = entry;
    const { finding } = shown;
    if (!finding?.text) shown.found = undefined;
    if (!view) return;
    await view.find(finding?.text ?? '', { matchCase: finding?.matchCase ?? false });
    if (view === entry.view && finding?.text && finding === shown.finding) shown.found = view.found;
  }

  /**
   * Copies what the last command to finish printed. Answers whether there was one to copy — a shell that
   * marks no commands has none, and neither has one whose output has left the history.
   */
  private async copyLastOutput(entry: PoolEntry): Promise<boolean> {
    const view = entry.view;
    const last = view && lastWithOutput(view.commands);
    if (!view || !last || !view.selectOutput(last)) return false;
    return view.copy();
  }

  /**
   * Has a terminal drawn, and answers with what there is to show of it: the same for as long as the terminal is there.
   *
   * **A host's description is used only where the surface has given none.** A host is mounted with the
   * terminal as it was when its tab was made, and the surface says what becomes of every terminal
   * (`describe`, `syncProcesses`) — so what a host holds can name a session that has ended,
   * and drawing that would put a dead screen over a terminal whose shell is running.
   */
  ensure(described: TerminalInfo, { isRecording = false }: { isRecording?: boolean } = {}): Readonly<ShownTerminal> {
    const info = this.latest.get(described.id) ?? described;
    const existing = this.entries.get(info.id);
    if (existing) {
      this.follow(existing, info);
      return existing.shown;
    }
    const entry: PoolEntry = {
      terminalId: info.id,
      info,
      isRecording,
      session: undefined,
      opening: null,
      view: null,
      source: null,
      attachedContainer: null,
      handlers: {},
      shown: shallowReactive({
        following: true,
        hasSelection: false,
        commands: [],
        folded: new Set<number>(),
        finding: null,
        found: undefined,
        undrawn: null,
        news: null,
      }),
    };
    this.entries.set(info.id, entry);
    this.draw(entry, info);
    return entry.shown;
  }

  /**
   * Shows a terminal in `host` and answers what that host may do with it.
   *
   * The newest host wins: one terminal is drawn in one place in a window, so attaching takes it from
   * whichever host had it, whose own release then detaches nothing.
   */
  attach(terminalId: string, host: HTMLElement, handlers: TerminalAttachmentHandlers = {}): TerminalAttachment | null {
    const entry = this.entries.get(terminalId);
    if (!entry) return null;

    let released = false;
    entry.handlers = handlers;

    // A person is looking at it: a reason to try a connection that could not be made
    this.reach(entry);
    if (entry.attachedContainer !== host) {
      entry.view?.unmount();
      entry.attachedContainer = host;
      entry.view?.setVisible(true);
      entry.view?.mount(host);
    }
    this.giveKeys(entry);

    return {
      terminalId,
      copy: () => entry.view?.copy() ?? Promise.resolve(false),
      selectAll: () => entry.view?.selectAll(),
      paste: (text) => void this.paste(entry, text),
      pasteClipboard: () => this.pasteClipboard(entry),
      clear: () => entry.view?.clear(),
      find: (sought) => {
        entry.shown.finding = sought;
        void this.look(entry);
      },
      stepTo: (to) => entry.view?.findNext(to === 'next' ? 1 : -1),
      copyLastOutput: () => this.copyLastOutput(entry),
      copyCommand: (command) => entry.view?.copyCommand(command) ?? Promise.resolve(false),
      setFolded: (command, folded) => {
        const others = [...entry.shown.folded].filter((id) => id !== command.id);
        entry.shown.folded = new Set(folded ? [...others, command.id] : others);
        this.applyFolds(entry);
      },
      rerun: (text) => {
        entry.view?.typeText(`${text}\r`);
      },
      focus: () => {
        if (!released) this.focus(terminalId);
      },
      refit: () => {
        if (!released) entry.view?.fit();
      },
      followOutput: () => entry.view?.follow(),
      reconnect: () => this.reach(entry),
      dismissNews: () => {
        entry.shown.news = null;
      },
      release: () => {
        if (released) return;
        released = true;
        this.detach(terminalId, host);
      },
    };
  }

  /** Takes a terminal out of `host`, if `host` is where it is */
  private detach(terminalId: string, host: HTMLElement): void {
    const entry = this.entries.get(terminalId);
    if (entry?.attachedContainer !== host) return;
    // It has them again where it is shown next, unless they were asked for elsewhere: its host may only have been drawn anew
    if (hasKeys(entry)) this.toFocus ??= terminalId;
    // Told first: a view that is unmounted says nothing, and the broker would go on fitting the terminal to it
    entry.view?.setVisible(false);
    entry.view?.unmount();
    entry.attachedContainer = null;
    entry.handlers = {};
  }

  /** Whether this window has the terminal on its screen */
  isShown(terminalId: string): boolean {
    return Boolean(this.entries.get(terminalId)?.attachedContainer);
  }

  /** The terminal is gone: its view with it */
  dispose(terminalId: string): void {
    const entry = this.entries.get(terminalId);
    if (!entry) return;
    entry.opening = null;
    this.undraw(entry);
    if (this.toFocus === terminalId) this.toFocus = null;
    this.entries.delete(terminalId);
    this.latest.delete(terminalId);
    if (this.entries.size === 0) this.unfollowWindow();
  }

  /** No view is left to redraw as the window changes theme, or to end with it */
  private unfollowWindow(): void {
    const unregister = this.unregisterDispose;
    this.unregisterDispose = null;
    unregister?.();
    this.unfollowTheme?.();
    this.unfollowTheme = null;
  }

  /** The surface is going: every view, and every connection they were drawn over */
  disposeAll(): void {
    this.unfollowWindow();
    for (const id of this.entries.keys()) this.dispose(id);
    const open = [...this.connections.values()];
    // Emptied first, so a connection closing here is not one that was lost
    this.connections.clear();
    this.latest.clear();
    this.retried.clear();
    this.toFocus = null;
    globalThis.window?.removeEventListener('pointerdown', this.pressed, { capture: true });
    for (const { stream } of open) stream.close();
    this.images?.dispose();
    this.images = null;
  }
}

export const terminalPool = new TerminalPool();
