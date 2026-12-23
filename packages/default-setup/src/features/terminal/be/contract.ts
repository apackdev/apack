// What the terminals take and answer. What they tell every window is the Code surface's to hear (`TerminalNews`).
import type { TerminalInfo } from './types.ts';

export type IncomingTerminalEvents =
  /**
   * Keystrokes, sent as typed and answered by nothing: the hottest send there is, and a terminal not found is
   * reported to the user rather than answered
   */
  | { type: 'INPUT'; terminalId: string; data: string }
  /** This window has stopped showing that terminal, so its fit no longer holds the grid down */
  | { type: 'STOPPED_FITTING'; terminalId: string }
  /** The person is looking at that terminal: what its programs have said they finished or failed at is seen */
  | { type: 'STATUS_SEEN'; terminalId: string }
  | { type: 'REWIND_CLOSE'; session: string }
  /** The window looking back through a recording measured how many cells fit where it draws it */
  | { type: 'REWIND_RESIZE'; session: string; cols: number; rows: number }
  /** The Code feature's settings changed, which are the terminals' too: a live terminal keeps the cursor it was given until it is told */
  | { type: 'SETTINGS_CHANGED' };

/**
 * What a window asks of the terminals. A terminal that is not there, or a broker that refused, is a failure whoever
 * asked is answered with and shows
 */
export type TerminalAsks = {
  /**
   * `target` is one of the settings' `terminalTargets`, by id: somewhere other than this machine to run it. Without a
   * `cwd` it starts in the user's home. Answered with the terminal *you* asked for: its id does not exist until it is
   * created, so nothing the asker sent could identify it. Every window hears `terminal.CREATED` as well, and none of
   * them opens it
   */
  CREATE: {
    args: { title?: string; cwd?: string; shell?: string; cols?: number; rows?: number; target?: string };
    answer: TerminalInfo;
    refuses: { 'not-ready': {}; 'limit-reached': {}; invalid: {} };
  };
  CLOSE: { args: { terminalId: string }; refuses: { 'not-ready': {}; 'not-found': {}; 'broker-refused': {} } };
  /** Start a new shell under a terminal that already exists, keeping its id and everything attached to it */
  RESTART: { args: { terminalId: string }; refuses: { 'not-ready': {}; 'not-found': {} } };
  /**
   * This window's fit. Answered with the grid the pty runs at when that is not the one asked for — another window's
   * smaller fit holds it — and `null` when it took
   */
  RESIZE: {
    args: { terminalId: string; cols: number; rows: number; cellWidth?: number; cellHeight?: number };
    answer: { terminalId: string; cols: number; rows: number } | null;
    refuses: { 'not-found': {} };
  };
  RENAME: { args: { terminalId: string; customTitle: string }; refuses: { 'not-found': {} } };
  /** The terminals there are */
  LIST: { answer: TerminalInfo[] };
  /** One of them, to open as a tab */
  GET: { args: { terminalId: string }; answer: TerminalInfo; refuses: { 'not-found': {} } };
  /** Whether that terminal's shell goes on running when the app is not, to be taken up again at the next start */
  KEEP: { args: { terminalId: string; kept: boolean }; refuses: { 'not-found': {}; invalid: {} } };
  /**
   * Open that terminal's recording to look back through, drawn at this size, for the window that asked: `session` is
   * what its view is drawn from, and it runs between `first` and `last`, in milliseconds since the Unix epoch
   */
  REWIND: {
    args: { terminalId: string; cols: number; rows: number };
    answer: { terminalId: string; session: string; first: number; last: number };
    refuses: { 'not-found': {} };
  };
  /**
   * Show an open recording as it was at `at`, in milliseconds since the Unix epoch. Answered with the moment it
   * shows now, `null` where the recording is not open
   */
  REWIND_SEEK: { args: { session: string; at: number }; answer: { session: string; at: number } | null };
};

export type Contract = {
  incoming: IncomingTerminalEvents;
  outgoing: never;
  asks: TerminalAsks;
};
