// What the API writes to the console. Every log event on the root event bus (from @apackdev/sdk/events, error reports and
// captured console calls) is printed there once
import { formatWithOptions, type InspectOptions } from 'node:util';
import type { LogLevel } from '@apackdev/sdk/events';
import { errorMessage, redactSecretText } from '@apackdev/sdk/utils/pure';
import { rootEvents } from '../transport/emitter.ts';

/** The level each console method logs at */
const LEVELS = { log: 'info', debug: 'debug', info: 'info', warn: 'warn', error: 'error' } as const satisfies Record<string, LogLevel>;
type ConsoleMethod = keyof typeof LEVELS;
const CONSOLE_METHODS = Object.keys(LEVELS) as ConsoleMethod[];

/** The console method each level prints with */
const PRINT_METHOD: Record<LogLevel, ConsoleMethod> = { debug: 'debug', info: 'log', warn: 'warn', error: 'error' };

/** The console's own formatting, without colors: the text also goes to the log sinks */
const INSPECT_OPTIONS: InspectOptions = { colors: false };

/**
 * The arguments as the console prints them, with API keys redacted. The arguments are only read, never copied or
 * changed, and formatting never throws out of a console call.
 */
function formatArgs(args: unknown[]): string {
  try {
    return redactSecretText(formatWithOptions(INSPECT_OPTIONS, ...args));
  } catch (error) {
    // A getter or custom inspect that throws, say
    return `[console arguments that couldn't be formatted: ${redactSecretText(errorMessage(error))}]`;
  }
}

/**
 * Takes over the process's console: a call to it becomes a log event, and every log event is printed once, by the
 * methods the console has now. Returns what gives the console back and ends the printing.
 */
export function captureConsole(): () => void {
  const original = Object.fromEntries(CONSOLE_METHODS.map((method) => [method, console[method]])) as Pick<Console, ConsoleMethod>;
  // `[source] message meta`, as its logger was called (already redacted)
  const stopPrinting = rootEvents.onLog(({ level, source, message, meta }) =>
    original[PRINT_METHOD[level]](...(source === undefined ? [] : [`[${source}]`]), message, ...(meta === undefined ? [] : [meta])),
  );
  for (const method of CONSOLE_METHODS) {
    // Every sink (the console, log events, app-events.log) gets the same redacted text
    console[method] = (...args: unknown[]) => rootEvents.emitLog({ level: LEVELS[method], message: formatArgs(args) });
  }
  return () => {
    Object.assign(console, original);
    stopPrinting();
  };
}
