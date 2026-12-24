/**
 * How the app writes a time, a size, a duration and a count. Times and numbers follow the reader's own locale; what has no
 * value to write is an empty string.
 */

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

/**
 * Making one of these costs far more than using it, and a list writes a time on every row, so what is drawn at once shares
 * them. What is drawn after that asks again which time zone the machine is in.
 */
const formats = new Map<string, Intl.DateTimeFormat>();

function write(date: Date, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify(options);
  let format = formats.get(key);
  if (!format) {
    if (formats.size === 0) queueMicrotask(() => formats.clear());
    formats.set(key, (format = new Intl.DateTimeFormat(undefined, options)));
  }
  return format.format(date);
}

/** The day: `12 Mar`, with its year when that is not this one */
export function formatDate(at: Moment | null | undefined, now: Moment = Date.now()): string {
  const date = toDate(at);
  if (!date) return '';
  const isThisYear = date.getFullYear() === new Date(now).getFullYear();
  return write(date, { day: 'numeric', month: 'short', ...(isThisYear ? {} : { year: 'numeric' }) });
}

/** The time of day: `14:05`, or `14:05:09` with its seconds, and `2:05 PM` where that is how it is written */
export function formatTime(at: Moment | null | undefined, options: { seconds?: boolean } = {}): string {
  const date = toDate(at);
  if (!date) return '';
  return write(date, { timeStyle: options.seconds ? 'medium' : 'short' });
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

/**
 * How long ago it was: `just now`, `5m ago`, `3h ago`, `12d ago`, and the day itself once that is over a month. On a page
 * `now` is `useNow()`'s, with which it goes on by itself
 */
export function formatRelativeTime(at: Moment | null | undefined, now: Moment): string {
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
