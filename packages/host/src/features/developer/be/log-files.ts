// Reading the app's log files: what is in them now, and what is added while a window looks at them.
//
// A log is a file and the one it replaced when it was full (`appendCappedLine`), together no more than twice the cap, so a
// page is made by reading both whole: the counts are then of everything there is, and a filter finds what is there. After
// that only what was added is read. When the file is replaced it starts over, which also drops what is gone from the disk.
import { open, type FileHandle } from 'node:fs/promises';
import type { LogLevel } from '@apackdev/sdk/logger';
import { olderLog } from '../../../logs.ts';
import { parseFilter, passesFilter } from '../filter.ts';
import { LOG_FIELDS, LOG_LEVELS, type LogLine, type LogPage, type LogRequest } from '../logs.ts';
import { readLogLine, shortened, type LogEntry } from './log-lines.ts';

/** How often a log that somebody looks at is asked whether it grew */
const POLL_MS = 500;
/** How much is read at a time. The server goes on with other work in between */
const CHUNK_BYTES = 256 * 1024;
/** How many characters of lines a page carries at most, however few lines that is */
const PAGE_LENGTH = 8_000_000;
/** How many sources a page names */
const PAGE_SOURCES = 200;
const NEWLINE = 0x0a;

/**
 * Hands `show` the page `request` asks for of the log at `file`, now and after every change, and `fail` what went wrong when
 * the file can't be read. Until the function it answers is called.
 */
export function followLog(
  file: string,
  request: Omit<LogRequest, 'log'>,
  { show, fail }: { show: (page: LogPage) => void; fail: (error: unknown) => void },
): () => void {
  const stopping = new AbortController();
  const log = openLog(file, request, stopping.signal);
  let timer: NodeJS.Timeout | undefined;
  const read = async () => {
    try {
      const page = await log.read();
      if (page && !stopping.signal.aborted) show(page);
    } catch (error) {
      if (!stopping.signal.aborted) fail(error);
    }
    if (!stopping.signal.aborted) timer = setTimeout(() => void read(), POLL_MS).unref();
  };
  void read();
  return () => {
    stopping.abort();
    clearTimeout(timer);
  };
}

/** A log and what of it matches. `read` takes in what was added since the last time, and answers the page if it changed */
export function openLog(file: string, request: Omit<LogRequest, 'log'>, signal?: AbortSignal): { read(): Promise<LogPage | undefined> } {
  let lines = linesOf(request);
  /** Which file the lines are from, and where the first one starts that wasn't whole yet */
  let position: { identity: string; end: number } | undefined;
  let isRead = false;

  /** Reads the older file, when there is one. `now` is the identity of the newer */
  const readOlder = async (now: string | undefined) => {
    const older = await openIfThere(olderLog(file));
    if (!older) return;
    try {
      const { identity, size } = await statOf(older);
      // The same file is one that was replaced after it was opened, and is read as the newer
      if (identity !== now)
        await eachLine(older, { from: 0, to: size, isFinished: true, signal }, (text, at) => lines.take(text, identity, at));
    } finally {
      await older.close();
    }
  };

  return {
    async read() {
      const newer = await openIfThere(file);
      try {
        const now = newer && (await statOf(newer));
        const goesOn = isRead && position?.identity === now?.identity && (position?.end ?? 0) <= (now?.size ?? 0);
        // Until this reading is through: the one after a failure starts over, whatever this one took in
        isRead = false;
        if (!goesOn) {
          lines = linesOf(request);
          await readOlder(now?.identity);
          position = now && { identity: now.identity, end: 0 };
        }
        const before = lines.taken;
        if (newer && now && position) {
          const { identity } = now;
          position.end = await eachLine(newer, { from: position.end, to: now.size, signal }, (text, at) => lines.take(text, identity, at));
        }
        isRead = true;
        return goesOn && lines.taken === before ? undefined : { file, ...lines.page() };
      } finally {
        await newer?.close();
      }
    },
  };
}

/** The lines that match `request`, as they are taken in one after the other, and the counts of them all */
function linesOf({ limit, levels = LOG_LEVELS, text = '', hidden = [], after }: Omit<LogRequest, 'log'>) {
  const filter = parseFilter(text, LOG_FIELDS);
  const isHidden = sourcePatterns(hidden);
  const counts: Record<LogLevel, number> = { error: 0, warn: 0, info: 0, debug: 0 };
  const sources = new Map<string, number>();
  /** The newest last, and never many more than a page shows */
  const kept: { line: LogLine; length: number }[] = [];
  let total = 0;
  let matching = 0;
  let lastAt = 0;

  const takeEntry = (entry: LogEntry, id: string, size: number) => {
    lastAt = entry.at ?? lastAt;
    if (after !== undefined && lastAt <= after) return;
    total += 1;
    if (entry.source) sources.set(entry.source, (sources.get(entry.source) ?? 0) + 1);
    if (isHidden(entry.source) || !passesFilter(filter, entryText(entry))) return;
    counts[entry.level] += 1;
    if (!levels.includes(entry.level)) return;
    matching += 1;
    const line = { id, ...shortened(entry, size) };
    kept.push({ line, length: line.size === undefined ? size : JSON.stringify(line).length });
    if (kept.length >= limit * 2) kept.splice(0, kept.length - limit);
  };

  let taken = 0;
  return {
    /** How many lines of the files it was given */
    get taken() {
      return taken;
    },
    /** Takes one line of the file `identity`, which starts at the byte `at` */
    take(text: string, identity: string, at: number) {
      if (!text.trim()) return;
      taken += 1;
      const entries = readLogLine(text);
      entries.forEach((entry, index) => takeEntry(entry, `${identity}:${at}${index > 0 ? `+${index}` : ''}`, text.length));
    },
    page(): Omit<LogPage, 'file'> {
      const shown: LogLine[] = [];
      let length = 0;
      for (const each of kept.slice(-limit).reverse()) {
        length += each.length;
        if (length > PAGE_LENGTH && shown.length > 0) break;
        shown.push(each.line);
      }
      return {
        lines: shown,
        matching,
        levels: { ...counts },
        sources: Array.from(sources, ([name, lines]) => ({ name, lines }))
          .sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name))
          .slice(0, PAGE_SOURCES),
        total,
      };
    },
  };
}

/** What a filter looks in, in small letters: the whole of an entry, or one of its fields */
function entryText(entry: LogEntry): (field?: string) => string {
  let whole: string | undefined;
  return (field) => {
    if (field === 'source') return (entry.source ?? '').toLowerCase();
    if (field === 'level') return entry.level;
    whole ??= [entry.message, entry.source, entry.data === undefined ? undefined : JSON.stringify(entry.data), entry.stack]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return whole;
  };
}

/** Whether a source is one of `patterns`, where `*` stands for anything */
function sourcePatterns(patterns: readonly string[]): (source: string | undefined) => boolean {
  if (patterns.length === 0) return () => false;
  // Everything but `*` is literal: a source like `action:<label>` holds what somebody typed
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^(?:${patterns.map((each) => each.split('*').map(literal).join('.*')).join('|')})$`, 's');
  return (source) => source !== undefined && pattern.test(source);
}

interface LineRange {
  from: number;
  to: number;
  /** Whether nothing is added to the file any more, so what follows its last line break is a line as well */
  isFinished?: boolean;
  signal?: AbortSignal;
}

/**
 * Hands `take` each line between two positions of the file, with where it starts, and answers where the first one starts
 * that has no end yet: its writer may be in the middle of it.
 */
async function eachLine(
  handle: FileHandle,
  { from, to, isFinished = false, signal }: LineRange,
  take: (text: string, at: number) => void,
): Promise<number> {
  const chunk = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, Math.max(1, to - from)));
  /** What was read of a line that goes on in the next chunk, and where that line starts */
  let begun: Buffer = Buffer.alloc(0);
  let start = from;
  for (let at = from; at < to && !signal?.aborted;) {
    const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, to - at), at);
    if (bytesRead === 0) break;
    at += bytesRead;
    // Split as bytes and decoded by the line: a chunk may end within a character
    const bytes = Buffer.concat([begun, chunk.subarray(0, bytesRead)]);
    let next = 0;
    for (let end = bytes.indexOf(NEWLINE); end !== -1; end = bytes.indexOf(NEWLINE, next)) {
      take(bytes.toString('utf8', next, end), start + next);
      next = end + 1;
    }
    start += next;
    begun = bytes.subarray(next);
  }
  if (!isFinished || begun.length === 0) return start;
  take(begun.toString('utf8'), start);
  return start + begun.length;
}

async function openIfThere(file: string): Promise<FileHandle | undefined> {
  try {
    return await open(file, 'r');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Which file this is, whatever it is called by now, and how long */
async function statOf(handle: FileHandle): Promise<{ identity: string; size: number }> {
  const { ino, birthtimeNs, size } = await handle.stat({ bigint: true });
  return { identity: `${ino}-${birthtimeNs}`, size: Number(size) };
}
