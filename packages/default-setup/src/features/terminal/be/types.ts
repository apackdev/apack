import type { ProgramStatusRecord } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import type { CodeSettings } from '#features/code/be/types.ts';

/** What the terminals read of the settings: the Code feature's hold theirs */
export type TerminalSettings = CodeSettings;

/**
 * One thing a terminal's program says it is doing, as a window is told it: the host's record with its text made
 * plain, and `seen` — whether the person has looked at the terminal since the record last changed
 */
export interface TerminalStatus extends ProgramStatusRecord {
  seen: boolean;
}

export interface TerminalInfo {
  id: IdOf;
  /**
   * The session a window draws this terminal from, by the name the terminal broker knows it by. Absent
   * while the terminal has no shell — one that ended and was kept.
   *
   * Not the terminal's own id, because a terminal is not its shell. A restart puts a new session under
   * the same terminal, and a window that went on drawing the old one would be drawing a shell that is gone.
   */
  session?: string;
  title: string;
  /** The name the person gave it, shown instead of `title` */
  customTitle?: string;
  /**
   * The shell's process id, for a diagnostic: `null` when it is not known.
   *
   * A window tells one generation from the next by it, which is what draws the seam between a dead shell's
   * output and its replacement's. It is unknown for a session taken up again rather than started (the broker
   * answers a pid only for a spawn), and there no seam is to be drawn: the shell is the one the window was
   * already watching.
   */
  pid: number | null;
  shell?: string;
  cwd: string;
  active: boolean;
  /**
   * How many shells this terminal has had, counting from one.
   *
   * Its id, its tab and its place in that tab outlive the process behind it, so a shell that crashed and one the
   * person restarted both leave the terminal where it was and start a new generation under it. The window tells one
   * generation from the next by the pid and writes the seam; this is what says how many there have been, for a window
   * that was not watching.
   */
  generation: number;
  /**
   * Whether what it prints is kept in a recording, which is what it can be looked back through from and
   * what lets its shell be kept running and found again. A terminal on a target is not, and nor is one
   * started while restoring terminals is off.
   */
  recorded?: boolean;
  /** Whether its shell goes on running when the app is not, which a window asks for with `KEEP` */
  kept?: boolean;
  /**
   * Where it runs when that is not this machine: the setting's id and label, and the `key` a window
   * draws its session from (`terminalViews`), which is there once a session on the target has been
   * reached. Absent for a terminal on this machine.
   */
  target?: { id: string; label: string; key?: string };
  /**
   * The terminal has no shell and was kept. Absent while one is running.
   *
   * `unreached` is a terminal this run has no shell for yet: one on a target it has not connected to, where there
   * may be a shell still, or one whose shell could not be started when the terminals were restored. Starting the
   * terminal again is what finds out.
   */
  exited?: { code: number | null; unreached?: true };
  /**
   * What its programs say they are doing (OSC 7501), every record as it stands. Absent when there is none.
   *
   * Claims, drawn and never acted on: any program in the terminal can write one, and `confirmed` says
   * whether the program in front was the one a record names. A terminal whose shell has gone keeps what
   * its programs finished or failed at until it is closed or started again.
   */
  statuses?: TerminalStatus[];
  /**
   * The session's columns when this was published, which is where a window starts from and not a live reading: a pty
   * has one size, the smallest of what the windows showing it fitted, and only the broker answers what it is now
   */
  cols: number;
  /** The session's rows when this was published; see `cols` */
  rows: number;
  /**
   * What ends a typed line for this shell. A window that runs a command has to end it the way the shell it runs in
   * expects, which only the backend knows: typed into a Windows console, `\n` is echoed and never runs.
   */
  submit: string;
}

/**
 * What the terminals tell every window, on the surface that shows them.
 *
 * What is on a terminal's screen is no event at all: a window draws it from the rows its session sends
 * (`TerminalInfo.session`). What a program did that is not on its screen is, and each of those is a claim the program
 * made, which a window decides about where the person is: whether text reaches their clipboard, whether a notification
 * is worth their attention.
 */
export type TerminalNews =
  /**
   * A terminal exists, and each window asks for the list again (`LIST`). It names the terminal and carries no
   * instruction: a window that did not ask for it must not open it, which is what the answer to `CREATE` is for
   */
  | { type: 'terminal.CREATED'; data: { terminalId: string } }
  | { type: 'terminal.CLIPBOARD'; data: { terminalId: string; text: string } }
  // `bellId` and `notificationId` name this one bell or notification: every window receives it, and it is shown once across them
  | { type: 'terminal.BELL'; data: { terminalId: string; bellId: string } }
  | { type: 'terminal.NOTIFIED'; data: { terminalId: string; notificationId: string; title: string; body: string } }
  /** How far along the program says it is; `percent` is `null` where it gave none, and `none` clears it */
  | {
      type: 'terminal.PROGRESS';
      data: { terminalId: string; state: 'none' | 'running' | 'error' | 'indeterminate' | 'paused'; percent: number | null };
    }
  /** The name the program gave its terminal, which is empty when it took the name back */
  | { type: 'terminal.TITLED'; data: { terminalId: string; title: string } }
  | { type: 'terminal.CLOSED'; data: { terminalId: string } }
  /**
   * The shell ended badly and the terminal was kept, so the person can read what it said and start it again where it
   * was. A shell that exits 0 is a person closing their terminal and sends `CLOSED` instead
   */
  | { type: 'terminal.CRASHED'; data: { terminalId: string; code: number | null } }
  /**
   * The grid the pty runs at now, which every window showing the terminal draws at: not necessarily the one a window
   * asked for, since it is the smallest any of them fitted. A window whose own fit was refused is told by the answer to
   * its `RESIZE`, that being news to nobody else
   */
  | { type: 'terminal.RESIZED'; data: { terminalId: string; cols: number; rows: number } }
  /** A new shell is running under a terminal that was already there; `generation` says how many it has had */
  | { type: 'terminal.RESTARTED'; data: TerminalInfo }
  | { type: 'terminal.RENAMED'; data: { terminalId: string; customTitle: string } }
  | { type: 'terminal.CWD_CHANGED'; data: { terminalId: string; cwd: string; title?: string } }
  /** Whether a terminal's shell outlives the app changed, which each window draws on its tab */
  | { type: 'terminal.KEPT'; data: { terminalId: string; kept: boolean } }
  /**
   * What a terminal's programs say they are doing changed, or what of it the person has seen did. Every record, as it
   * stands: a window replaces what it held. Empty when there is none
   */
  | { type: 'terminal.STATUS'; data: { terminalId: string; statuses: TerminalStatus[] } };
