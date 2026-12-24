// The app's log files, as the Logs page asks for them and as it is shown them.
import type { LogLevel } from '@apackdev/sdk/events';

/**
 * Each log by name: a file of one JSON object to a line, and beside it the one it replaced when it was full
 * (`appendCappedLine`). `app` is what the server and its packs log, `window` what the windows do, and `main` what the
 * main process does, which repeats what the server prints.
 */
export const LOG_FILES = { app: 'app-events.log', window: 'renderer.jsonl', main: 'main.jsonl' } as const;
export type LogName = keyof typeof LOG_FILES;

export const LOG_LEVELS = ['error', 'warn', 'info', 'debug'] as const satisfies readonly LogLevel[];

/** What a filter's `name:` may ask for in a log */
export const LOG_FIELDS = ['source', 'level'] as const;

export interface LogRequest {
  readonly log: LogName;
  /** How many of the newest lines to show */
  readonly limit: number;
  /** The levels to show, every one when absent */
  readonly levels?: readonly LogLevel[];
  /** Words to look for (`parseFilter`) */
  readonly text?: string;
  /** The sources to leave out. `*` stands for anything: `action:*` */
  readonly hidden?: readonly string[];
  /** Shows only what was logged after this moment, in ms */
  readonly after?: number;
}

export interface LogLine {
  /** Which line it is: the same one for as long as a file holds it */
  readonly id: string;
  /** When it was logged, in ms. A line that is only partly there may not say */
  readonly at?: number;
  readonly level: LogLevel;
  readonly source?: string;
  readonly message: string;
  /** What was logged beside the message */
  readonly data?: unknown;
  readonly stack?: string;
  /** Which start of the app it is from */
  readonly run?: string;
  /** Whether the app was stopped while it wrote this line, so that the rest is missing */
  readonly isPartial?: true;
  /** How many characters the line has in the file, when it is too long to be shown whole */
  readonly size?: number;
}

export interface LogPage {
  /** Where the log is */
  readonly file: string;
  /** The newest first */
  readonly lines: readonly LogLine[];
  /** How many lines match. `lines` holds the newest of them */
  readonly matching: number;
  /** How many there are of each level among those that match in everything else */
  readonly levels: Readonly<Record<LogLevel, number>>;
  /** What logged, the busiest first, with how many lines each wrote; the hidden ones too */
  readonly sources: readonly { readonly name: string; readonly lines: number }[];
  /** How many lines there are to look through */
  readonly total: number;
}
