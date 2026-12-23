/**
 * How the app writes a time, a size, a duration, a count and a keyboard shortcut. Times and numbers follow the reader's
 * own locale; what has no value to write is an empty string.
 */
import { primaryModifierIsMeta, type KeyboardShortcut } from '@apackdev/sdk/fe';

/** A moment: milliseconds since 1970, an ISO string or a `Date` */
export type Moment = number | string | Date;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const toDate = (at: Moment | null | undefined): Date | undefined => {
  if (at === null || at === undefined || at === '') return undefined;
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

/** Making one of these costs far more than using it, and a list writes a time on every row */
const formats = new Map<string, Intl.DateTimeFormat>();

function write(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.DateTimeFormat(undefined, options)));
  return format.format(date);
}

/** The day: `12 Mar`, with its year when that is not this one */
export function formatDate(at: Moment | null | undefined, now: Moment = Date.now()): string {
  const date = toDate(at);
  if (!date) return '';
  const isThisYear = date.getFullYear() === new Date(now).getFullYear();
  return write(date, { day: 'numeric', month: 'short', ...(isThisYear ? {} : { year: 'numeric' }) });
}

/** The time of day: `14:05`, or `14:05:09` with its seconds */
export function formatTime(at: Moment | null | undefined, options: { seconds?: boolean } = {}): string {
  const date = toDate(at);
  if (!date) return '';
  return write(date, { hour: '2-digit', minute: '2-digit', ...(options.seconds ? { second: '2-digit' } : {}) });
}

/** The day and the time: `Today, 14:05`, `Yesterday, 14:05`, `12 Mar, 14:05` */
export function formatDateTime(at: Moment | null | undefined, now: Moment = Date.now()): string {
  const date = toDate(at);
  if (!date) return '';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const day = date.toDateString();
  const name = day === new Date(now).toDateString() ? 'Today' : day === yesterday.toDateString() ? 'Yesterday' : formatDate(date, now);
  return `${name}, ${formatTime(date)}`;
}

/** How long ago it was: `just now`, `5m ago`, `3h ago`, `12d ago`, and the day itself once that is over a month */
export function formatRelativeTime(at: Moment | null | undefined, now: Moment = Date.now()): string {
  const date = toDate(at);
  if (!date) return '';
  const elapsed = new Date(now).getTime() - date.getTime();
  if (elapsed < MINUTE) return 'just now';
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h ago`;
  if (elapsed < 30 * DAY) return `${Math.floor(elapsed / DAY)}d ago`;
  return formatDate(date, now);
}

const SIZE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** `512 B`, `1.2 KB`, `34 MB`: one decimal while the number has a single digit */
export function formatSize(bytes: number): string {
  let size = bytes;
  let unit = 0;
  // What rounds up to 1024 is written as one of the next unit
  while (Math.round(size) >= 1024 && unit < SIZE_UNITS.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const digits = unit > 0 && size < 9.95 ? 1 : 0;
  return `${size.toFixed(digits)} ${SIZE_UNITS[unit]}`;
}

/** How long something took: `850ms`, `1.2s`, `45s`, `1m 5s`, `2h 3m` */
export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) return `${Math.round(milliseconds)}ms`;
  if (milliseconds < 9950) return `${(milliseconds / 1000).toFixed(1)}s`;
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** `1,234`, or with what is counted `1 file` and `1,234 files`; `plural` is for a word that takes more than an `s` */
export function formatCount(count: number, noun?: string, plural = `${noun}s`): string {
  const number = count.toLocaleString();
  return noun === undefined ? number : `${number} ${count === 1 ? noun : plural}`;
}

/** Keys to press together: what a hotkey setting holds, or the same written `cmd+shift+p` */
export type Shortcut = string | KeyboardShortcut;

/** The modifiers in the order a keyboard's own system writes them, each with how it is written there */
const ON_MAC = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘' };
// `cmd` is the machine's own accelerator, which is Control everywhere else (`matchesHotkey`)
const ELSEWHERE = { cmd: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };

/** Keys whose own name isn't what a keyboard has on them: on a Mac, and elsewhere */
const KEY_NAMES: Record<string, [mac: string, elsewhere: string]> = {
  arrowleft: ['←', '←'],
  arrowright: ['→', '→'],
  arrowup: ['↑', '↑'],
  arrowdown: ['↓', '↓'],
  enter: ['⏎', 'Enter'],
  tab: ['⇥', 'Tab'],
  backspace: ['⌫', 'Backspace'],
  delete: ['⌦', 'Delete'],
  escape: ['Esc', 'Esc'],
  pageup: ['PgUp', 'PgUp'],
  pagedown: ['PgDn', 'PgDn'],
  ' ': ['Space', 'Space'],
};

/** The parts of `cmd+shift+p`. A plus at the end is the key itself */
const parts = (joined: string): string[] => joined.split(/\+(?!$)/);

function readShortcut(shortcut: Shortcut): { modifiers: Set<string>; keys: string[] } {
  // Arrow keys pressed together are one key of a hotkey setting, joined by the same `+`
  const all = typeof shortcut === 'string' ? parts(shortcut) : [...shortcut.modifiers, ...parts(shortcut.key)];
  const modifiers = new Set<string>();
  const keys: string[] = [];
  for (const part of all) {
    const name = part.toLowerCase() === 'option' ? 'alt' : part.toLowerCase();
    if (Object.hasOwn(ON_MAC, name)) modifiers.add(name);
    else keys.push(part);
  }
  return { modifiers, keys };
}

/** Each key of a shortcut as this machine's keyboard has it: `⇧`, `⌘` and `P` on a Mac, `Ctrl`, `Shift` and `P` elsewhere */
export function shortcutKeys(shortcut: Shortcut, isMac = primaryModifierIsMeta()): string[] {
  const { modifiers, keys } = readShortcut(shortcut);
  const names = Object.entries(isMac ? ON_MAC : ELSEWHERE).flatMap(([modifier, name]) => (modifiers.has(modifier) ? [name] : []));
  const keyName = (key: string) => KEY_NAMES[key.toLowerCase()]?.[isMac ? 0 : 1] ?? (key.length === 1 ? key.toUpperCase() : key);
  return [...new Set(names), ...keys.map(keyName)];
}

/** A shortcut as one text: `⇧⌘P` on a Mac, `Ctrl+Shift+P` elsewhere */
export function formatShortcut(shortcut: Shortcut, isMac = primaryModifierIsMeta()): string {
  return shortcutKeys(shortcut, isMac).join(isMac ? '' : '+');
}

/** A shortcut as `aria-keyshortcuts` writes it, with the browser's own names: `Shift+Meta+P` */
export function ariaShortcut(shortcut: Shortcut, isMac = primaryModifierIsMeta()): string {
  const { modifiers, keys } = readShortcut(shortcut);
  const names = {
    ctrl: 'Control',
    alt: 'Alt',
    shift: 'Shift',
    cmd: isMac ? 'Meta' : 'Control',
  };
  const held = Object.entries(names).flatMap(([modifier, name]) => (modifiers.has(modifier) ? [name] : []));
  return [...new Set(held), ...keys.map((key) => (key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key))].join('+');
}
