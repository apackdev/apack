import { settingsOf } from '#generated/settings.ts';
import * as path from 'path';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import type { Read } from '@apackdev/state';
import type { TerminalInfo, TerminalSettings } from './types.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { terminalCommands } from './repository/index.ts';
import { createLogger } from '@apackdev/sdk/events';
import { services } from '@apackdev/sdk/services';
import type {
  ProgramStatusRecord,
  TerminalCursorBlink,
  TerminalCursorStyle,
  TerminalListeners,
  TerminalSession,
} from '@apackdev/sdk/services';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { AppSettings } from '@apackdev/sdk';
import { directoryToStart, shellToStart } from './known-shells.ts';
import { toldStatuses } from './statuses.ts';
import { integrationDirectory, integrationFor, MARKS_KEY_VARIABLE } from './shell-integration.ts';

const logger = createLogger('terminal');

/**
 * **What this terminal's shell is doing, as one fact rather than four flags.**
 *
 * Stored in `terminalSystem.data` as plain JSON (holding only `sessionId`, never a live broker handle).
 * `publishedTerminal` derives `active` and `exited` from this field so no path can describe a terminal
 * as live and dead at once.
 */
export type TerminalShellState =
  | { readonly kind: 'live'; readonly sessionId: string; readonly opening: number }
  | { readonly kind: 'closing'; readonly sessionId: string; readonly opening: number }
  | { readonly kind: 'exited'; readonly code: number | null; readonly unreached?: true; readonly closing?: true };

/** Plain serializable record held per terminal in `terminalSystem.data.terminals`. */
export interface TerminalRecord {
  readonly info: Omit<TerminalInfo, 'active' | 'exited'>;
  readonly state: TerminalShellState;
  readonly resumes?: string;
  readonly status?: {
    readonly session: string;
    readonly records: readonly ProgramStatusRecord[];
    readonly seen: number;
  };
}

/**
 * The terminal as everything outside this feature sees it: what it is, plus what its shell is doing.
 * Derived on the way out and never stored.
 */
export const publishedTerminal = (terminal: Read<TerminalRecord>): TerminalInfo => ({
  ...terminal.info,
  active: terminal.state.kind !== 'exited',
  ...(terminal.state.kind === 'live' && { session: terminal.state.sessionId }),
  ...(terminal.state.kind === 'exited' && {
    exited: { code: terminal.state.code, ...(terminal.state.unreached && { unreached: true as const }) },
  }),
  ...(terminal.status?.records.length && {
    statuses: toldStatuses(terminal.status.records as readonly ProgramStatusRecord[], terminal.status.seen),
  }),
});

/** What closing a terminal did. */
export type TerminalClose = 'ending' | 'closed' | 'refused' | 'unknown';

export type TerminalDbWrite =
  | { readonly kind: 'create'; readonly args: Parameters<typeof terminalCommands.create>[0] }
  | { readonly kind: 'recordSession'; readonly id: IdOf; readonly session: string; readonly recorded: boolean }
  | { readonly kind: 'markClosed'; readonly id: IdOf };

/** Applies a deferred terminal persistence write inside a `@apackdev/state` step transaction. */
export function applyTerminalDbWrite(write: TerminalDbWrite): void {
  switch (write.kind) {
    case 'create':
      transact(() => terminalCommands.create(write.args));
      break;
    case 'recordSession':
      transact(() => terminalCommands.recordSession(write.id, write.session, write.recorded));
      break;
    case 'markClosed':
      try {
        terminalCommands.markClosed(write.id);
      } catch (error) {
        logger.error(`Could not close ${write.id}`, { error });
      }
      break;
  }
}

/** A recording opened to be looked back through, as the window that opened it is told of it */
export interface OpenedRewind {
  terminalId: string;
  /** The session a view attaches to */
  session: string;
  /** The moments it runs between, in milliseconds since the Unix epoch */
  first: number;
  last: number;
}

/**
 * The cursor a session starts with and returns to on a reset, from the code settings.
 */
export function cursorDefaultsOf(settings: TerminalSettings | undefined): {
  style: TerminalCursorStyle;
  blink: TerminalCursorBlink;
} {
  const blink = settings?.cursorBlink;
  return {
    style: settings?.cursorStyle ?? 'bar',
    blink: blink === 'on' || blink === 'off' ? blink : 'program',
  };
}

/** Where the recordings are: a folder for each terminal that has one, named by its id */
const recordings = (): string => path.join(resolveAppEnvironment().userDataDir, 'apack', 'terminal-recordings');

/**
 * Where a terminal's recording is kept: what its shell printed, so the terminal can be reopened where it
 * left off and looked back through.
 */
export const recordingFor = (id: string): string => path.join(recordings(), id);

/** Removes the recording of a terminal that was closed, if it had one */
export async function removeRecording(id: string): Promise<void> {
  // One that can't be removed now goes at the next start (`removeStrayRecordings`)
  await rm(recordingFor(id), { recursive: true, force: true }).catch(() => {});
}

/** Removes whatever is with the recordings and belongs to no terminal, which nothing would ever read or remove again */
export async function removeStrayRecordings(isTerminal: (id: string) => boolean): Promise<void> {
  const there = await readdir(recordings()).catch((): string[] => []);
  await Promise.all(there.filter((name) => !isTerminal(name)).map(removeRecording));
}

/**
 * A command line as the arguments it is: split at spaces, with quotes holding a part together and a
 * backslash taking the next character as it is.
 */
export function commandArguments(line: string): string[] {
  const parts: string[] = [];
  let part: string | undefined;
  let quote: string | undefined;
  for (let at = 0; at < line.length; at += 1) {
    const character = line[at]!;
    if (quote !== undefined) {
      if (character === quote) quote = undefined;
      else if (character === '\\' && quote === '"' && at + 1 < line.length) part = (part ?? '') + line[(at += 1)];
      else part = (part ?? '') + character;
    } else if (character === '"' || character === "'") {
      quote = character;
      part ??= '';
    } else if (character === '\\' && at + 1 < line.length) {
      part = (part ?? '') + line[(at += 1)];
    } else if (/\s/.test(character)) {
      if (part !== undefined) parts.push(part);
      part = undefined;
    } else {
      part = (part ?? '') + character;
    }
  }
  if (part !== undefined) parts.push(part);
  return parts;
}

/** Whether a terminal started on this machine under `settings` is recorded */
export function recordsTerminals(settings = settingsOf('code').get()): boolean {
  return settings?.restoreTerminals !== false;
}

export class TerminalTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerminalTargetError';
  }
}

/** The target a terminal was asked to run on, from the settings, or `undefined` for this machine. */
export function targetNamed(id: string | undefined, settings = settingsOf('code').get()) {
  if (id === undefined) return undefined;
  const found = settings?.terminalTargets?.find((target) => target.id === id);
  if (!found) throw new TerminalTargetError(`Settings → Code has no terminal target ${JSON.stringify(id)}`);
  const command = commandArguments(found.command);
  if (command.length === 0) throw new TerminalTargetError(`The terminal target ${found.label} has no command. Add one in Settings → Code.`);
  return { id: found.id, label: found.label, command };
}

/** What a terminal's descriptor says of where it runs, for one that is not on this machine */
export function targetOf(target: { id: string; label: string } | undefined, session: TerminalSession) {
  return target && session.target !== null ? { target: { id: target.id, label: target.label, key: session.target } } : {};
}

export function shellFor(shell: string | undefined): string {
  const chosen = shellToStart(shell);
  if (chosen.refused !== undefined) {
    logger.warn(
      `This machine does not start ${chosen.refused}; using ${chosen.shell}. `
        + 'A shell has to be the login shell or listed in /etc/shells.',
    );
  }
  return chosen.shell;
}

export function directoryFor(cwd: string | undefined): string {
  const chosen = directoryToStart(cwd);
  if (chosen.refused !== undefined) {
    logger.warn(`${chosen.refused} is not a directory to start in; using ${chosen.cwd}`);
  }
  return chosen.cwd;
}

export function sanitizeTitle(title: string): string {
  // Remove any control characters and limit length
  // oxlint-disable-next-line no-control-regex
  return title.replace(/[\x00-\x1F\x7F]/g, '').substring(0, 100);
}

/** Sends a session the cursor default the settings give (`SetCursorDefaults`). */
export async function arrangeCursor(session: TerminalSession, settings: TerminalSettings | undefined): Promise<void> {
  const { style, blink } = cursorDefaultsOf(settings);
  await session
    .setCursorDefaults(style, blink)
    .catch((error: unknown) => logger.error('Could not set the cursor default of a terminal', { error }));
}

/** Writes shell integration startup hooks when enabled and supported for `shell`. */
export async function arrangeIntegration(shell: string, settings = settingsOf('code').get()) {
  if (settings?.enableShellIntegration === false) return undefined;

  const directory = integrationDirectory();
  const arrangement = integrationFor(shell, directory);
  if (!arrangement) return undefined;

  try {
    for (const file of arrangement.files) {
      const hook = path.join(directory, file.at);
      await mkdir(path.dirname(hook), { recursive: true });
      await writeFile(hook, file.contents);
    }
  } catch (error) {
    logger.warn('Could not write shell integration; the terminal will not report its directory', { error });
    return undefined;
  }
  return arrangement;
}

/** The grid a shell starts with: a window that shows it says how much room it has as it draws it */
const START_SIZE = { cols: 80, rows: 24 };

/**
 * What a program goes by that wants to know whether its terminal is light or dark, as two numbers of the palette: the
 * text's and the ground's. The broker answers no question about colors, so this is how it learns.
 *
 * A window that follows the machine's own theme is the only one that knows which that is, and a session outlives it, so for
 * that setting a program is told that the ground is dark.
 */
const groundToTell = (): string => (services.settings.get<AppSettings>({ kind: 'app' }).appearance === 'light' ? '0;15' : '15;0');

/** Starts a terminal's shell on this machine (with integration + recording) or on a named target. */
export async function openTerminalSession(
  id: string,
  { shell, cwd, target }: { shell: string; cwd: string; target?: { command: string[] } },
  restore: boolean,
  settings: TerminalSettings | undefined,
  listeners: TerminalListeners,
): Promise<TerminalSession> {
  const env = { COLORFGBG: groundToTell() };
  const openHere = async () => {
    const integration = await arrangeIntegration(shell, settings);
    const marksKey = integration?.keyed ? randomBytes(16).toString('hex') : undefined;
    return services.terminal.open(
      {
        ...START_SIZE,
        shell,
        cwd,
        args: integration?.args,
        env: { ...env, ...integration?.env, ...(marksKey && { [MARKS_KEY_VARIABLE]: marksKey }) },
        ...(marksKey && { marksKey }),
        ...(recordsTerminals(settings) && { record: recordingFor(id), restore }),
      },
      listeners,
    );
  };
  const session = target
    ? await services.terminal.at({ command: target.command }).open({ ...START_SIZE, env }, listeners)
    : await openHere();
  await arrangeCursor(session, settings);
  return session;
}
