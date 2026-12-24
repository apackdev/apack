// A line of a log file, as what was logged. The server's lines say it outright. The main process writes down what was
// given to its `console`, and what a window reports is an object among that.
import { stripVTControlCharacters } from 'node:util';
import type { LogLevel } from '@apackdev/sdk/events';
import { LOG_LEVELS, type LogLine } from '../logs.ts';

export type LogEntry = Omit<LogLine, 'id' | 'size'>;

/** What every line starts with, in all of the files */
const START = '{"timestamp":';

/**
 * What `text`, one line of a file, holds. That is one entry, except where the app was stopped within a line: the next
 * start goes on right behind it, so there are two, and the first of them is marked as partial.
 */
export function readLogLine(text: string): LogEntry[] {
  const whole = parsedLine(text);
  if (whole) return [whole];
  const next = text.lastIndexOf(START);
  const rest = next > 0 ? parsedLine(text.slice(next)) : undefined;
  const partial = rest ? text.slice(0, next) : text;
  return [...(partial.trim() ? [partialLine(partial)] : []), ...(rest ? [rest] : [])];
}

/** How many characters of each a page shows */
const SHOWN = { message: 4_000, stack: 16_000, data: 16_000 };

/** `entry` as a page shows it: whole, or cut and with the `size` its line has in the file */
export function shortened(entry: LogEntry, size: number): LogEntry & { size?: number } {
  // No part of a line is longer than the line
  if (size <= SHOWN.message) return entry;
  const { message, stack, data } = entry;
  const json = data === undefined ? '' : JSON.stringify(data);
  if (message.length <= SHOWN.message && (stack?.length ?? 0) <= SHOWN.stack && json.length <= SHOWN.data) return entry;
  return {
    ...entry,
    message: cutTo(message, SHOWN.message),
    ...(stack !== undefined && { stack: cutTo(stack, SHOWN.stack) }),
    // As text once it is cut: part of an object is no object
    ...(json.length > SHOWN.data && { data: cutTo(json, SHOWN.data) }),
    size,
  };
}

const cutTo = (text: string, length: number) => (text.length > length ? `${text.slice(0, length)}…` : text);

function parsedLine(text: string): LogEntry | undefined {
  let line: unknown;
  try {
    line = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(line)) return undefined;
  const { timestamp, startupId, level, message, source, stack, args, ...rest } = line;
  const said = Array.isArray(args)
    ? saidToConsole(args, String(message ?? ''))
    : { message: String(message ?? ''), source, stack, data: rest };
  return entryOf({ timestamp, startupId, level, ...said });
}

/** What the start of a line still says of it, and the line itself for its message */
function partialLine(text: string): LogEntry {
  const [, timestamp, level] = /^\{"timestamp":"([^"]*)"(?:,"startupId":"[^"]*")?(?:,"level":"(\w+)")?/.exec(text) ?? [];
  return { ...entryOf({ timestamp, level, message: text }), isPartial: true };
}

interface Said {
  message: string;
  source?: unknown;
  stack?: unknown;
  data?: unknown;
}

function entryOf({ timestamp, startupId, level, message, source, stack, data }: Said & Record<string, unknown>): LogEntry {
  const at = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
  const held = onlyMeta(data);
  // What the server prints has its colours for a terminal in it
  return {
    ...(!Number.isNaN(at) && { at }),
    level: LOG_LEVELS.find((known) => known === level) ?? ('info' satisfies LogLevel),
    ...(typeof source === 'string' && source && { source }),
    message: stripVTControlCharacters(message),
    ...(held !== undefined && { data: held }),
    ...(typeof stack === 'string' && stack && { stack: stripVTControlCharacters(stack) }),
    ...(typeof startupId === 'string' && { run: startupId }),
  };
}

/** What `console` was given: words, and objects among them. `text` is the whole as the file's writer put it in words */
function saidToConsole(args: readonly unknown[], text: string): Said {
  const objects = args.filter((arg) => typeof arg === 'object' && arg !== null);
  const words = args.filter((arg) => typeof arg !== 'object' || arg === null).map(String);
  const [report] = objects;
  if (objects.length === 1 && isObject(report) && (typeof report.source === 'string' || typeof report.message === 'string')) {
    const { source, message, stack, ...data } = report;
    if (typeof message === 'string' && message && !words.includes(message)) words.push(message);
    return { ...namedBefore(words.join(': ')), source, stack, data };
  }
  // An error leaves nothing of itself in JSON; its stack is in the words
  const isInWords = objects.some((object) => Object.keys(object).length === 0);
  const said = isInWords ? text : words.join(' ');
  const [message = '', ...frames] = said.split(/\n(?=\s+at )/);
  return {
    ...namedBefore(message),
    ...(frames.length > 0 && { stack: said }),
    ...(!isInWords && objects.length > 0 && { data: objects.length === 1 ? report : objects }),
  };
}

/** The source a line of the main process names in front of what it says: `[API Server]: ready` */
function namedBefore(text: string): { message: string; source?: string } {
  const [prefix, source] = /^\[([^\]\n]{1,60})\]:?\s*/.exec(text) ?? [];
  return prefix && prefix.length < text.length ? { message: text.slice(prefix.length), source } : { message: text };
}

/** An entry's data without the wrapping, or nothing when it holds nothing */
function onlyMeta(data: unknown): unknown {
  if (!isObject(data)) return data;
  const { meta, ...rest } = data;
  if (Object.values(rest).every((value) => value === undefined)) return isObject(meta) && Object.keys(meta).length === 0 ? undefined : meta;
  return data;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
