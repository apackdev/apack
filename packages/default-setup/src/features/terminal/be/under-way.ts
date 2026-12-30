// What the terminals run that ends with the app
import { terminalSpokenOf } from '../terminal-name.ts';
import type { TerminalInfo } from './types.ts';

/** The commands under way, but for those of a terminal that is kept running without the app */
export const commandsUnderWay = (terminals: Readonly<Record<string, TerminalInfo | null>>): string[] =>
  Object.values(terminals).flatMap((terminal) =>
    terminal?.command === undefined || terminal.kept
      ? []
      : [`The terminal “${terminalSpokenOf(terminal)}”: ${terminal.command || 'a command'}`],
  );
