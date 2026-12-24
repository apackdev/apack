/**
 * Terminal sessions, owned by the app and operated through this.
 *
 * **A pack never owns a pty.** It asks for a session and is handed something it can write to and end; the process lives
 * in the broker, outside the API process, so no session's lifetime is the API's.
 *
 * **Every operation is a promise, and that is a fact about the broker rather than a style.** A session is a socket away,
 * so a write cannot answer in the same turn: code that treats a write as settled when it returns is wrong about this.
 *
 * **This is the session as its owner holds it, and drawing one is not here.** A window that draws a session attaches to
 * the broker as a view, over a connection of its own (`terminalViews`, `@apackdev/sdk/fe`), named by the session's id. So
 * any number of windows draw one session, and one that closes ends nothing. How large a session is follows from them: the
 * largest grid that every window showing it has room for.
 *
 * The shapes a session reports in are the broker's own (`@apackdev/terminal-view`), of which these are the fields that an
 * owner reads.
 */

/**
 * How a command ended, or that it has not: one value, which says who said so.
 *
 * **`exited` is the only one that is an exit status.** A session opened with a `marksKey` takes its commands from marks
 * that carry the key and from nothing else, so nothing a program printed into the terminal (a file shown, a log, a web
 * response) can be read as one. `claimed` is what a session opened without a key heard: every marker believed, so a
 * status that anything could have printed.
 *
 * Code that acts on a command having succeeded asks `commandSucceeded`, never a status by itself.
 */
export type CommandOutcome =
  /** It has not ended. One still waiting at its prompt has not begun either, which its `startedMs` says */
  | { readonly kind: 'running' }
  /** It exited with this status, as a mark carrying the session's key reported */
  | { readonly kind: 'exited'; readonly code: number }
  /**
   * It is over, in a session with a key, and no keyed mark said how: the shell reported the end with no status, a later
   * command began while it ran, or the session ended while it ran
   */
  | { readonly kind: 'unknown'; readonly reason: 'noStatus' | 'superseded' | 'sessionEnded' }
  /** Something printed that it ended, with this status where it gave one. A session without a key has no other */
  | { readonly kind: 'claimed'; readonly code: number | null };

/**
 * Whether a command is known to have succeeded: it exited with a status of zero, and a mark carrying its session's key is
 * what said so. **The one question to ask before acting on success.** A status that was only claimed answers `false`
 * whatever it is, as does a command still running and one whose end is unknown.
 */
export function commandSucceeded({ outcome }: { readonly outcome: CommandOutcome }): boolean {
  return outcome.kind === 'exited' && outcome.code === 0;
}

/** One command a session's shell reported. In a session without a `marksKey`, everything but `id` is what something printed */
export interface TerminalCommand {
  /** Larger for each command of a session, and never reused */
  readonly id: number;
  readonly command: string | null;
  /**
   * Where the shell was: when the command began, in a session without a key, and when it ended, in one with, which is
   * what a keyed mark carries. `null` where neither said
   */
  readonly cwd: string | null;
  /** Milliseconds since the Unix epoch; `finishedMs` is `null` while it runs */
  readonly startedMs: number | null;
  readonly finishedMs: number | null;
  readonly outcome: CommandOutcome;
}

/**
 * Something a session's program did that is not on its screen, told as it happens and once.
 *
 * Every one is a claim the program made, and what to do about a title, a notification or text it wants on the clipboard
 * is the owner's to decide. Except what a session opened with a `marksKey` says of its commands, which only its shell
 * could have.
 */
export type TerminalEvent =
  /** The program named its terminal. Empty when it took the name back */
  | { readonly kind: 'title'; readonly title: string }
  | { readonly kind: 'bell' }
  /** The program asked for this text to be put on the clipboard */
  | { readonly kind: 'clipboard'; readonly data: string }
  | { readonly kind: 'notification'; readonly title: string; readonly body: string }
  /** How far along the program says it is. `percent` is `null` where it gave none */
  | {
      readonly kind: 'progress';
      readonly state: 'none' | 'running' | 'error' | 'indeterminate' | 'paused';
      readonly percent: number | null;
    }
  | { readonly kind: 'commandStarted'; readonly record: TerminalCommand }
  | { readonly kind: 'commandFinished'; readonly record: TerminalCommand }
  /** The directory the shell reported, decoded and in no platform's own spelling: a file URL gives `/C:/Users/…` on Windows */
  | { readonly kind: 'cwdChanged'; readonly cwd: string }
  /** One record of what the session's programs say they are doing is new, or stands differently */
  | { readonly kind: 'programStatus'; readonly record: ProgramStatusRecord }
  /** The record with this id is gone. One for each: what was beneath it is told by itself */
  | { readonly kind: 'programStatusCleared'; readonly id: string };

/**
 * One thing a program says it is doing (OSC 7501, the Program Status Protocol): idle, working, done, blocked on the
 * person, or failed.
 *
 * **A claim, to show and never to act on.** Any program in the terminal can write a report, and one naming another
 * program is as well formed as an honest one: a file printed to the terminal can say an agent is asking for permission.
 * `confirmed` is what the broker could check of it. `title` and `message` are text the program chose, free of control
 * characters and still not markup.
 *
 * The broker keeps the records by the protocol's rules: a program's command ending takes what it was in the middle of,
 * and what it finished or failed at stays until it is replaced or the session ends.
 */
export interface ProgramStatusRecord {
  /** Which record this is. Empty for the program itself; `build/test` is beneath `build` */
  readonly id: string;
  /**
   * What the program says it is doing: at rest (`idle`), `working`, unable to go on until the person does something
   * (`blocked`), finished with something they have not looked at (`done`), or failed (`error`)
   */
  readonly state: 'idle' | 'working' | 'blocked' | 'done' | 'error';
  /** What a blocked program needs. `null` for every other state, and where it did not say */
  readonly kind: 'permission' | 'question' | 'auth' | null;
  /** How far along, from 0 to 100, where the program gave a figure */
  readonly progress: number | null;
  /** The program's name for a machine to match on (`codex`, `claude-code`): its own, or its nearest ancestor record's */
  readonly app: string | null;
  /** A short label for the record */
  readonly title: string | null;
  /** One line saying what it is doing, waiting for or finished */
  readonly message: string | null;
  /**
   * Moved by every report that changed a record of this session, so a later change is a larger number. What "has the
   * person seen this" is compared on, within one session
   */
  readonly changed: number;
  /** When the record entered the state it is in, in milliseconds since the Unix epoch. To show and to order by; decide nothing on it */
  readonly sinceMs: number;
  /**
   * Whether the program in front of the terminal was the one the record names, when the record was taken: `matched`,
   * `mismatched` when it was another program, and `unknown` when there was nothing to compare: the record names no
   * program, or the platform cannot say what is in front (Windows)
   */
  readonly confirmed: 'matched' | 'mismatched' | 'unknown';
}

/** What a session's owner hears from it. All of it is news: nobody asked, and none of it answers a call. */
export interface TerminalListeners {
  /**
   * What the program did that is not on its screen, as it happens. What it had by the time that could be heard is told
   * first: its title, its folder and what it said it is doing (which a session that was taken up has in `statuses`).
   * Anything else from before then, a bell or a notification, is told to nobody. The title and the folder of a session that
   * was `restored` may still be those of the shell before it then, and are until its own says others.
   */
  onEvent?(event: TerminalEvent): void;
  /**
   * The process ended, however it ended: a code when it exited, the name of a signal when one killed it, and never both.
   * Both are `null` when the end was inferred rather than reported: the host lost its connection to the broker, or the
   * program was gone before anybody could hear how it went.
   */
  onExit(code: number | null, signal: string | null): void;
}

/**
 * The shape a session's cursor is drawn in by default, which a program changes with DECSCUSR and a reset returns to. The
 * inactive shape a view draws when it does not have the keyboard is the window's own, not the session's.
 */
export type TerminalCursorStyle = 'block' | 'bar' | 'underline';

/**
 * Whether a session's cursor blinks when no program has asked for a cursor (`on` and `program` blink; `off` is steady).
 * With `program` and the shape `block`, a program's DEC mode 12 changes that too; otherwise it does not. A program that
 * asks for a cursor (DECSCUSR) is given its blink whichever this is.
 */
export type TerminalCursorBlink = 'on' | 'off' | 'program';

/** One session, as its owner holds it */
export interface TerminalSession {
  /**
   * Which broker the session is on, as a window is told it to draw the session: `null` for this machine's, and otherwise
   * the key of the target it was opened on (`TerminalService.at`).
   */
  readonly target: string | null;
  /** The host's id for the session, which names no other: not after its broker is gone and another one runs, either */
  readonly id: string;
  /** The process id, for a diagnostic, or `null` where the broker did not say. Nothing addresses a session by it */
  readonly pid: number | null;
  /**
   * Whether what it prints is being recorded: a recording that was asked for and could not be opened leaves a session
   * without one. `null` for a session taken up with `adopt`, since whoever opened it was told.
   */
  readonly recorded: boolean | null;
  /** Whether it began with the screen its recording held */
  readonly restored: boolean;
  /** Whether it goes on running when the app is not, as it was when the session was opened or taken up (`keep`) */
  readonly kept: boolean;
  /** What its programs said they are doing when it was taken up. One that was opened is told all of it as events */
  readonly statuses: readonly ProgramStatusRecord[];
  /** Text to type at it */
  write(data: string): Promise<void>;
  /**
   * The cursor a program starts with and returns to on a reset. A program's own choice (DECSCUSR) holds until it resets,
   * so this sets the default and does not override the program.
   */
  setCursorDefaults(style: TerminalCursorStyle, blink: TerminalCursorBlink): Promise<void>;
  /**
   * Whether the session goes on running when the app is not: kept, it is not ended when the app quits, and `sessions()`
   * finds it when the app next starts.
   */
  keep(kept: boolean): Promise<void>;
  /**
   * Ends the session and its process tree, and answers once both have ended: its recording can be opened then. Explicit
   * termination, as distinct from a view closing.
   */
  terminate(): Promise<void>;
}

/** A session that is running, as a caller that did not open it is told of it */
export interface TerminalSessionSummary {
  readonly id: string;
  readonly pid: number | null;
  readonly cols: number;
  readonly rows: number;
  /** Whether it was asked to outlive the app (`TerminalSession.keep`) */
  readonly kept: boolean;
  /** What its program last named the terminal, and where its shell last said it was */
  readonly title: string;
  readonly cwd: string | null;
}

/**
 * A recording opened to be looked back through. It is drawn like a session, in the size the terminal had then, and has no
 * process: what is typed at it goes nowhere.
 */
export interface TerminalRewind {
  readonly id: string;
  /** The moments the recording runs between, in milliseconds since the Unix epoch */
  readonly first: number;
  readonly last: number;
  /** Shows it as it was at `at`, answering the moment shown: `at` held to what the recording covers */
  seek(at: number): Promise<number>;
  close(): Promise<void>;
}

/** What a session is opened with */
export interface TerminalSessionOptions {
  /** The grid it starts with, until a window draws it */
  cols: number;
  rows: number;
  /** The program, and its arguments: a shell's launch arguments are how shell integration is arranged. Without it, the user's login shell */
  shell?: string;
  args?: readonly string[];
  /** Added to the environment the session is started in, which carries none of the app's own identity */
  env?: Readonly<Record<string, string>>;
  /** The broker's own without it */
  cwd?: string;
  /**
   * A folder to record the session in: what its program writes, so that its screen can be picked up by the session that
   * replaces it (`restore`) and looked back through (`rewind`). It holds everything the program printed, so it is recorded
   * only where asked, in a folder only the user can read, and the oldest goes once there is a lot.
   */
  record?: string;
  /** Begin with the screen and history `record` already holds, and carry the recording on */
  restore?: boolean;
  /**
   * What vouches for the shell's marks: 32 lowercase hexadecimal characters the owner also gives the shell (in its
   * environment, for a hook that reads it and takes it out again) and nothing else.
   *
   * **With one, the session's commands are what its shell said and nothing else.** Without one, every marker is believed
   * and how a command ended is `claimed`. Which it is holds for the session's whole life, and a key that is not one is
   * refused rather than opened without.
   *
   * **Proof against what is printed, not against what runs**: a program running as the user in that shell can read the key.
   */
  marksKey?: string;
}

/** The sessions of one broker */
export interface TerminalSessions {
  /** Starts a program in a new session */
  open(options: TerminalSessionOptions, listeners: TerminalListeners): Promise<TerminalSession>;
  /**
   * Takes up a session that is already running, by the id it was given when it started, or answers `null` where none has
   * that id: a session outlives the process that opened it on purpose, and this is what a restarted one reaches it by.
   */
  adopt(id: string, listeners: TerminalListeners): Promise<TerminalSession | null>;
  /** Every session that is running, which is how the ones a previous run of the app kept are found */
  sessions(): Promise<readonly TerminalSessionSummary[]>;
}

/** How a pack opens a terminal session on this machine */
export interface TerminalService extends TerminalSessions {
  /** Opens the recording in the folder `recording` to be looked back through, showing its end */
  rewind(recording: string): Promise<TerminalRewind>;
  /** Sessions somewhere else: another machine, a container, wherever `target`'s command runs. Their paths are that machine's */
  at(target: TerminalTarget): TerminalSessions;
}

/**
 * Somewhere a terminal can run that is not this machine, as the command that reaches it.
 *
 * The command runs the terminal broker's proxy there (`ssh host apack-terminal proxy`, `docker exec -i box apack-terminal
 * proxy`, with `--socket <path>` where the broker there is not to be the one at its default address) and is given as the
 * arguments it is, never as a line for a shell to split. The broker's binary has to be on the far side, in the version this
 * app has; nothing here puts it there.
 */
export interface TerminalTarget {
  readonly command: readonly string[];
}
