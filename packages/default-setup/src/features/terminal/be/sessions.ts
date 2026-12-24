// Where a terminal's shell runs and is recorded, and what it is started with.
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import type { AppSettings } from '@apackdev/sdk';
import { createLogger } from '@apackdev/sdk/events';
import { services } from '@apackdev/sdk/services';
import type {
  TerminalCursorBlink,
  TerminalCursorStyle,
  TerminalListeners,
  TerminalSession,
  TerminalSessions,
} from '@apackdev/sdk/services';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import { settingsOf } from '#generated/settings.ts';
import { directoryToStart, shellToStart } from './known-shells.ts';
import { integrationDirectory, integrationFor, MARKS_KEY_VARIABLE } from './shell-integration.ts';
import type { TerminalSettings } from './types.ts';

const logger = createLogger('terminal');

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

/** The target the settings have by this id */
export const targetSetting = (id: string) =>
  settingsOf('code')
    .get()
    ?.terminalTargets?.find((target) => target.id === id);

/** Where a terminal is to run that names a target of the settings, or `undefined` for this machine. Throws what is wrong with one that can't be run */
export function targetNamed(id: string | undefined) {
  if (id === undefined) return undefined;
  const found = targetSetting(id);
  if (!found) throw new Error(`Settings → Code has no terminal target ${JSON.stringify(id)}`);
  const command = commandArguments(found.command);
  if (command.length === 0) throw new Error(`The terminal target ${found.label} has no command. Add one in Settings → Code.`);
  return { id: found.id, label: found.label, command };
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

/** Sends a session the cursor default the settings give */
export async function arrangeCursor(session: TerminalSession): Promise<void> {
  const { style, blink } = cursorDefaultsOf(settingsOf('code').get());
  await session
    .setCursorDefaults(style, blink)
    .catch((error: unknown) => logger.error('Could not set the cursor default of a terminal', { error }));
}

/** Writes a startup hook that isn't there as it should be, whole or not at all: the shell of another terminal may be reading it */
async function writeHook(hook: string, contents: string): Promise<void> {
  if ((await readFile(hook, 'utf8').catch(() => undefined)) === contents) return;
  await mkdir(path.dirname(hook), { recursive: true });
  const made = `${hook}.${randomBytes(6).toString('hex')}`;
  await writeFile(made, contents);
  await rename(made, hook);
}

/** What a shell is started with to tell where it is and what it runs, where that is wanted and known for `shell` */
async function arrangeIntegration(shell: string, settings: TerminalSettings | undefined) {
  if (settings?.enableShellIntegration === false) return undefined;

  const directory = integrationDirectory();
  const arrangement = integrationFor(shell, directory);
  try {
    for (const file of arrangement?.files ?? []) await writeHook(path.join(directory, file.at), file.contents);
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

/** Where the sessions of a terminal are: on this machine, or where the command of its target leads */
const sessionsOn = (target: ReturnType<typeof targetNamed>): TerminalSessions =>
  target ? services.terminal.at({ command: target.command }) : services.terminal;

/** What a terminal's shell is started from */
export interface ShellPlace {
  readonly id: string;
  readonly shell: string;
  readonly cwd: string;
  /** Where it runs that is not this machine. Nothing here is of any use there: no shell, no folder, no startup file */
  readonly target?: { readonly id: string } | undefined;
  /** The session it was in before */
  readonly resumes: string | undefined;
}

/**
 * The shell a terminal had before, where that still runs, and else a new one, under what its recording holds if `restore`.
 * None is started once `signal` says that it is wanted no more; one that was asked for by then is still answered
 */
export async function startShell(
  terminal: ShellPlace,
  restore: boolean,
  listeners: TerminalListeners,
  signal: AbortSignal,
): Promise<TerminalSession> {
  const { id, shell, cwd, resumes } = terminal;
  const target = targetNamed(terminal.target?.id);
  const sessions = sessionsOn(target);
  const running = resumes === undefined ? null : await sessions.adopt(resumes, listeners);
  if (running) return running;
  signal.throwIfAborted();

  const env = { COLORFGBG: groundToTell() };
  if (target) return sessions.open({ ...START_SIZE, env }, listeners);
  const settings = settingsOf('code').get();
  const integration = await arrangeIntegration(shell, settings);
  const marksKey = integration?.keyed ? randomBytes(16).toString('hex') : undefined;
  return sessions.open(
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
}

/** Ends a session that nothing here holds, if it still runs */
export async function endSession(session: string, target?: string): Promise<void> {
  const left = await sessionsOn(targetNamed(target)).adopt(session, { onExit() {} });
  await left?.terminate();
}

/** Ends the sessions of this machine that were kept running and that no terminal shows */
export async function endUnclaimedSessions(isShown: (session: string) => boolean, signal: AbortSignal): Promise<void> {
  const sessions = await services.terminal.sessions().catch((error: unknown) => {
    logger.warn('Could not look for sessions that belong to no terminal', { error });
    return [];
  });
  for (const { id, kept } of sessions) {
    if (signal.aborted) return;
    if (!kept || isShown(id)) continue;
    await endSession(id).then(
      () => logger.info(`Ended session ${id}, which was left running and belongs to no terminal`),
      (error: unknown) => logger.warn(`Could not end session ${id}, which belongs to no terminal`, { error }),
    );
  }
}
