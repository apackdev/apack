// The terminal service over the broker the app runs, for a spec with a data folder of its own: one broker for a data
// folder is the rule, so this is also what keeps a spec away from the broker of whoever runs it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ClockController } from '@apackdev/clock';
import { afterAll, afterEach } from 'vitest';
import type { TerminalEvent, TerminalListeners } from '@apackdev/sdk/services';
import { settles } from '@apackdev/sdk/testing/waiting';
import { createTerminalService, findBrokerBinary, socketPath, type TerminalServiceOptions } from '../../src/services/terminal.ts';

/** Whether there is a broker to run, and a shell to run on it. Windows has a broker, and none of the programs used here */
export const RUNS_SHELLS = findBrokerBinary() !== undefined && process.platform !== 'win32';

/** A data folder of the calling file's own, which the broker's address and key come from, and which goes with the file */
export function ownDataFolder(): string {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'terminal-')));
  process.env.APACK_ENV = 'test';
  process.env.APACK_USER_DATA_DIR = folder;
  afterAll(() => {
    // On Windows a broker's address is a pipe, and in no folder
    if (process.platform !== 'win32') fs.rmSync(path.dirname(socketPath()), { recursive: true, force: true });
    fs.rmSync(folder, { recursive: true, force: true });
  });
  return folder;
}

let closes: Array<() => unknown> = [];
afterEach(async () => {
  for (const close of closes.reverse()) await close();
  closes = [];
});

/** To be done when the case is over, last thing first */
export const afterwards = (close: () => unknown): void => void closes.push(close);

/** A service as the app has one, which is left when the case is over */
export function service(options?: Partial<TerminalServiceOptions>): ReturnType<typeof createTerminalService> {
  const started = createTerminalService({ clock: new ClockController().clock, theme: () => 'dark', ...options });
  afterwards(() => started.shutdown());
  return started;
}

/** What a session's holder hears. What its program prints a holder never sees, so a case has the program say it as a title */
export function holder() {
  const events: TerminalEvent[] = [];
  const ends: Array<{ code: number | null; signal: string | null }> = [];
  const listeners: TerminalListeners = {
    onEvent: (event) => events.push(event),
    onExit: (code, signal) => ends.push({ code, signal }),
  };
  /** The first event that `is` finds something in, once it has come */
  const hears = <T>(is: (event: TerminalEvent) => T | undefined | false, what: string): Promise<T> =>
    settles(() => {
      for (const event of events) {
        const found = is(event);
        if (found) return found;
      }
      throw new Error(`${what} has not come, among ${JSON.stringify(events)}`);
    });
  return {
    listeners,
    events,
    ends,
    hears,
    /** The titles its program has set, until one is `text` */
    isTitled: (text: string) => hears((event) => event.kind === 'title' && event.title === text, `The title ${JSON.stringify(text)}`),
    hasEnded: () =>
      settles(() => {
        if (ends.length === 0) throw new Error('The session has not ended');
        return ends[0]!;
      }),
  };
}

/** What runs a line of shell and is a session for as long as that runs */
export const running = (script: string) => ({ cols: 80, rows: 24, shell: '/bin/sh', args: ['-c', script] });

/** The line that has a program say `text`, which its shell may still replace things in, as the terminal's title */
export const title = (text: string): string => `printf '\\033]2;%s\\007' "${text}"`;

/** Whether a process is there, asked of the system and not of the broker */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
