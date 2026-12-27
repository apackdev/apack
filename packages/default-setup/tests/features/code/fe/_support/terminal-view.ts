// `@apackdev/terminal-view`, as much of it as the code surface's pool uses, standing in for the real one.
//
// The real view paints on a canvas and speaks to a broker, neither of which a case about the pool or a
// host has: what they are about is which session a terminal is drawn from, where it is mounted, and what
// the host and the broker are told. So the stand-in records exactly that (every view made, with the session
// it was made for and what was asked of it) and lets a case say what a real view would have reported. Its
// broker has every session it is asked for, and answers unless a case holds the answer back (`broker`).
// oxlint-disable-next-line apack/terminal-view -- what stands in for it has its types
import type { CommandRecord, Font, GridSize, Theme, ViewOptions, ViewportHint } from '@apackdev/terminal-view';
import type { TerminalViewStream } from '@apackdev/sdk/fe';

/** What the broker answered with for one session, which a view is drawn from */
export interface FakeSource {
  readonly sessionId: number;
  /** What the broker was told of the view: the room it has, and whether it is on the screen and has the keyboard */
  readonly hints: ViewportHint[];
  disposed: boolean;
  /** Has the mounted view shown a screen of this size, as the session's was at that moment */
  shows(size: GridSize): void;
}

export interface FakeView {
  /** The number of the session it was made for */
  readonly session: number;
  /** Whether a selection is copied as the pointer is let go, as the view was last told */
  readonly copyOnSelect: boolean;
  setCopyOnSelect(on: boolean): void;
  /** The commands that were asked to have their output copied, by id, in order */
  readonly copiedCommands: number[];
  /** The folds the view was last given: each run of lines, first to last */
  readonly folds: Array<{ first: number; last: number }>;
  setFolds(folds: Array<{ first: number; last: number }>): void;
  copyCommand(command: { id: number }): Promise<boolean>;
  readonly element: HTMLDivElement;
  readonly options: ViewOptions;
  /** The setter calls a view was given after it was made, in order: which setter, and the value it was given */
  readonly settingChanges: Array<{ setter: 'setCursorInactive' | 'setLinkPreview'; value: string }>;
  setCursorInactive(style: string): void;
  setLinkPreview(mode: string): void;
  /** The colours it was made in, and each it was given since */
  readonly themes: Theme[];
  setTheme(theme: Theme): void;
  /** What it draws in */
  readonly font: Font;
  setFont(font: Font): void;
  /** The element it is mounted in, or `null` while no host has it */
  mountedIn: HTMLElement | null;
  mounts: number;
  disposed: boolean;
  dispose(): void;
  focused: number;
  fits: number;
  followed: number;
  cleared: number;
  selectedAll: number;
  readonly pasted: string[];
  /** What a paste fails with, where it does */
  pasteFailure: Error | undefined;
  copies: number;
  /** What the view was asked to find, in order, and how many matches each search is said to have */
  readonly searches: string[];
  /** Whether each search asked for the needle's own case */
  readonly matchCases: boolean[];
  matches: number;
  /** Whether the next search is said to have stopped before the oldest line */
  stoppedShort: boolean;
  /** Which match it is on, from one */
  current: number;
  /** The commands the session's shell is said to have marked, and the ones whose output was selected */
  readonly commands: CommandRecord[];
  readonly selectedOutputs: number[];
  /** The commands whose output the history no longer has, so that there is none to select */
  readonly outOfHistory: Set<number>;
  /** The shell has marked these by now. As a real view does, it writes them in the one list it has, and hands that over each time */
  reportCommands(...commands: CommandRecord[]): void;
  /** Its host has room for this many cells, as a real view measures it */
  reportFit(cols: number, rows: number): void;
  reportFollowing(following: boolean): void;
  reportSelection(selected: boolean): void;
  reportFound(matches: number): void;
}

/** A connection to a broker that a case holds the far end of: what arrives on it and when it ends are the case's to say */
export interface FakeStream extends TerminalViewStream {
  readonly target: string | undefined;
  closed: number;
  /** Bytes arrive, as they do once a broker has answered */
  answer(): void;
  /** The connection ends without the window having closed it */
  drop(): void;
}

export function fakeStream(target?: string): FakeStream {
  const data = new Set<(chunk: Uint8Array) => void>();
  const closing = new Set<() => void>();
  return {
    target,
    closed: 0,
    answer() {
      for (const listener of data) listener(Uint8Array.of(0));
    },
    drop() {
      for (const listener of closing) listener();
    },
    write() {},
    onData(listener) {
      data.add(listener);
      return () => {
        data.delete(listener);
      };
    },
    onClose(listener) {
      closing.add(listener);
      return () => {
        closing.delete(listener);
      };
    },
    close() {
      this.closed += 1;
    },
  };
}

/** Every view the pool has made, oldest first, and what the broker answered with for each session it was asked for */
export const views: FakeView[] = [];
export const sources: FakeSource[] = [];
/** The connections to a broker that were made, by the target each was asked for */
export const connections: Array<string | undefined> = [];
/** The broker's answers: with `holds` set it gives none until the case lets it, each by the session that was asked for */
export const broker: { holds: boolean; readonly held: Map<number, () => void> } = { holds: false, held: new Map() };

/** Lets every answer arrive that isn't held back: the stand-in gives it at once, which is still a few turns later */
export async function settled(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
}

export const lastView = (): FakeView => {
  const view = views.at(-1);
  if (!view) throw new Error('The pool has made no view');
  return view;
};

/** One cell of a font, in the proportions of the terminals' own */
export const measure = (_context: unknown, { size }: Font) => ({ cellWidth: size * 0.6, cellHeight: size * 1.25, baseline: size });

/** What takes the frames of a session, of which a case only gives the size */
interface Sink {
  onFrame(frame: { size: GridSize }): void;
}

/** What can't be written to a broker, such as more text than fits in one message */
export class WireError extends Error {
  constructor(readonly kind: string) {
    super(kind);
  }
}

/** What `vi.mock('@apackdev/terminal-view', …)` answers with */
export function viewModule(): Record<string, unknown> {
  class TerminalClient {
    static async connect(stream: TerminalViewStream & { target?: string }): Promise<TerminalClient> {
      connections.push(stream.target);
      return new TerminalClient();
    }
    async attachSession(sessionId: number): Promise<FakeSource> {
      if (broker.holds) await new Promise<void>((give) => broker.held.set(sessionId, give));
      const hints: ViewportHint[] = [];
      const sinks = new Set<Sink>();
      const source = {
        sessionId,
        hints,
        disposed: false,
        subscribe: (sink: Sink) => {
          sinks.add(sink);
          return () => sinks.delete(sink);
        },
        shows: (size: GridSize) => sinks.forEach((sink) => sink.onFrame({ size })),
        sendViewportHint: (hint: ViewportHint) => {
          hints.push(hint);
        },
        dispose() {
          this.disposed = true;
        },
      };
      sources.push(source);
      return source;
    }
  }

  /** The pictures of the terminals, of which a case only sees whether it is let go */
  class ImageCache {
    disposed = false;
    dispose(): void {
      this.disposed = true;
    }
  }

  class TerminalView implements FakeView {
    readonly session: number;
    readonly element = document.createElement('div');
    /** What has the keys while the terminal has them */
    private readonly field = this.element.appendChild(document.createElement('textarea'));
    mountedIn: HTMLElement | null = null;
    mounts = 0;
    disposed = false;
    focused = 0;
    fits = 0;
    followed = 0;
    cleared = 0;
    selectedAll = 0;
    readonly pasted: string[] = [];
    pasteFailure: Error | undefined;
    copies = 0;
    readonly searches: string[] = [];
    readonly matchCases: boolean[] = [];
    matches = 0;
    current = 0;
    readonly commands: CommandRecord[] = [];
    readonly selectedOutputs: number[] = [];
    readonly outOfHistory = new Set<number>();
    /** Whether a selection is copied as the pointer is let go, as the view was last told */
    copyOnSelect: boolean;

    private visible = true;
    private size = { cols: 80, rows: 24 };
    private unsubscribe: (() => void) | undefined;
    font: Font;

    constructor(
      private readonly source: FakeSource & { sendViewportHint(hint: ViewportHint): void; subscribe(sink: Sink): () => void },
      readonly options: ViewOptions,
    ) {
      this.font = options.font;
      this.copyOnSelect = options.copyOnSelect ?? false;
      this.session = source.sessionId;
      this.field.setAttribute('aria-label', 'Terminal input');
      this.themes.push(options.theme);
      views.push(this);
    }

    mount(host: HTMLElement): void {
      host.appendChild(this.element);
      this.mountedIn = host;
      this.mounts += 1;
      this.unsubscribe = this.source.subscribe({ onFrame() {} });
      this.hint();
    }
    setFont(font: Font): void {
      this.font = font;
    }
    /** What a view says of itself while it is mounted, and only then */
    private hint(): void {
      if (this.mountedIn)
        this.source.sendViewportHint({ size: this.size, cellPx: { width: 8, height: 16 }, visible: this.visible, focused: false });
    }
    setVisible(visible: boolean): void {
      if (visible === this.visible) return;
      this.visible = visible;
      this.hint();
    }
    unmount(): void {
      this.element.remove();
      this.mountedIn = null;
      this.unsubscribe?.();
    }
    dispose(): void {
      this.unmount();
      this.disposed = true;
    }
    focus(): void {
      this.focused += 1;
      this.field.focus();
    }
    setCopyOnSelect(on: boolean): void {
      this.copyOnSelect = on;
    }
    readonly settingChanges: Array<{ setter: 'setCursorInactive' | 'setLinkPreview'; value: string }> = [];
    setCursorInactive(style: string): void {
      this.settingChanges.push({ setter: 'setCursorInactive', value: style });
    }
    setLinkPreview(mode: string): void {
      this.settingChanges.push({ setter: 'setLinkPreview', value: mode });
    }
    readonly themes: Theme[] = [];
    setTheme(theme: Theme): void {
      this.themes.push(theme);
    }
    readonly copiedCommands: number[] = [];
    folds: Array<{ first: number; last: number }> = [];
    setFolds(folds: Array<{ first: number; last: number }>): void {
      this.folds = folds.map((fold) => ({ ...fold }));
    }
    reportCommands(...commands: CommandRecord[]): void {
      this.commands.splice(0, this.commands.length, ...commands);
      this.options.onCommands?.(this.commands);
    }
    async copyCommand(command: { id: number }): Promise<boolean> {
      this.copiedCommands.push(command.id);
      return true;
    }
    fit(): void {
      this.fits += 1;
    }
    follow(): void {
      this.followed += 1;
      this.options.onFollowingChange?.(true);
    }
    clear(): void {
      this.cleared += 1;
    }
    selectAll(): void {
      this.selectedAll += 1;
    }
    async paste(text: string): Promise<void> {
      if (this.pasteFailure) throw this.pasteFailure;
      this.pasted.push(text);
    }
    async copy(): Promise<boolean> {
      this.copies += 1;
      return true;
    }
    /** Whether the search is said to have stopped before the oldest line, as a case-sensitive one over a long history does */
    stoppedShort = false;
    async find(needle: string, options: { matchCase?: boolean } = {}): Promise<number> {
      this.searches.push(needle);
      this.matchCases.push(options.matchCase ?? false);
      const total = needle === '' ? 0 : Math.min(this.matches, 1000);
      this.current = total > 0 ? 1 : 0;
      // The end of a search is told as one that found nothing. The first answer of one is not, where it is nothing
      if (needle === '') this.options.onFound?.(this.found);
      return total;
    }
    get found(): { current: number; total: number; more: boolean } {
      const searched = Boolean(this.searches.at(-1));
      return {
        current: this.current,
        total: searched ? Math.min(this.matches, 1000) : 0,
        more: searched && (this.matches > 1000 || this.stoppedShort),
      };
    }
    findNext(direction: -1 | 1 = 1): void {
      const held = Math.min(this.matches, 1000);
      if (held === 0) return;
      this.current = ((this.current - 1 + direction + held) % held) + 1;
      this.options.onFound?.(this.found);
    }
    async selectOutput(command: CommandRecord): Promise<boolean> {
      this.selectedOutputs.push(command.id);
      return command.outputLine !== null && !this.outOfHistory.has(command.id);
    }

    reportFit(cols: number, rows: number): void {
      this.size = { cols, rows };
      this.options.onFit?.({ columns: cols, rows, cellWidth: 8, cellHeight: 16 });
      this.hint();
    }
    reportFollowing(following: boolean): void {
      this.options.onFollowingChange?.(following);
    }
    reportSelection(selected: boolean): void {
      this.options.onSelectionChange?.(selected);
    }
    /** Output changed what a search found, as a search the view runs again by itself says */
    reportFound(matches: number): void {
      this.matches = matches;
      this.options.onFound?.(this.found);
    }
  }

  return { TerminalClient, ImageCache, TerminalView, WireError, measure, xtermPalette: (ansi: readonly number[]) => [...ansi] };
}
