import { describe, expect, it } from 'vitest';
import {
  ariaShortcut,
  formatCount,
  formatDate,
  formatDateTime,
  formatDuration,
  formatRelativeTime,
  formatShortcut,
  formatSize,
  formatTime,
  shortcutKeys,
} from '../src/format.ts';

const now = new Date(2026, 2, 12, 14, 5, 9);
const ago = (milliseconds: number) => new Date(now.getTime() - milliseconds);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('a moment', () => {
  it('names the year only when it is another one', () => {
    expect(formatDate(now, now)).not.toContain('2026');
    expect(formatDate(new Date(2024, 2, 12), now)).toContain('2024');
  });

  it('writes seconds only when asked', () => {
    expect(formatTime(now)).not.toContain('09');
    expect(formatTime(now, { seconds: true })).toContain('09');
  });

  it('calls the last two days by name', () => {
    expect(formatDateTime(now, now)).toBe(`Today, ${formatTime(now)}`);
    expect(formatDateTime(ago(DAY), now)).toBe(`Yesterday, ${formatTime(now)}`);
    expect(formatDateTime(ago(2 * DAY), now)).toBe(`${formatDate(ago(2 * DAY), now)}, ${formatTime(now)}`);
  });

  it('says how long ago it was until that is over a month', () => {
    expect(formatRelativeTime(ago(59_000), now)).toBe('just now');
    expect(formatRelativeTime(ago(5 * MINUTE + 30_000), now)).toBe('5m ago');
    expect(formatRelativeTime(ago(23 * HOUR), now)).toBe('23h ago');
    expect(formatRelativeTime(ago(29 * DAY), now)).toBe('29d ago');
    expect(formatRelativeTime(ago(40 * DAY), now)).toBe(formatDate(ago(40 * DAY), now));
  });

  it('reads an ISO string, and writes nothing for what is no moment', () => {
    expect(formatRelativeTime(ago(MINUTE).toISOString(), now)).toBe('1m ago');
    for (const format of [formatDate, formatTime, formatDateTime, formatRelativeTime]) {
      expect([format(undefined), format(null), format(''), format('not a date')]).toEqual(['', '', '', '']);
    }
  });
});

describe('a size', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1023.6, '1.0 KB'],
    [1536, '1.5 KB'],
    [10 * 1024, '10 KB'],
    [1024 * 1024 - 1, '1.0 MB'],
    [34.4 * 1024 * 1024, '34 MB'],
    [5 * 1024 ** 5, '5120 TB'],
  ])('writes %d bytes as %s', (bytes, text) => {
    expect(formatSize(bytes)).toBe(text);
  });
});

describe('a duration', () => {
  it.each([
    [0, '0ms'],
    [850, '850ms'],
    [1234, '1.2s'],
    [9_980, '10s'],
    [59_400, '59s'],
    [59_900, '1m 0s'],
    [65_000, '1m 5s'],
    [2 * HOUR + 3 * MINUTE, '2h 3m'],
  ])('writes %d ms as %s', (milliseconds, text) => {
    expect(formatDuration(milliseconds)).toBe(text);
  });
});

describe('a count', () => {
  it('agrees with its noun', () => {
    expect(formatCount(1234)).toBe((1234).toLocaleString());
    expect([formatCount(1, 'file'), formatCount(0, 'file'), formatCount(2, 'entry', 'entries')]).toEqual([
      '1 file',
      '0 files',
      '2 entries',
    ]);
  });
});

describe('a shortcut', () => {
  it('is written as the keyboard of the machine has it', () => {
    const setting = { key: 'p', modifiers: ['cmd', 'shift'] };
    expect(formatShortcut(setting, true)).toBe('⇧⌘P');
    expect(formatShortcut(setting, false)).toBe('Ctrl+Shift+P');
    expect(formatShortcut('cmd+shift+p', true)).toBe('⇧⌘P');
    expect([formatShortcut('cmd+Enter', true), formatShortcut('cmd+Enter', false)]).toEqual(['⌘⏎', 'Ctrl+Enter']);
  });

  it('names Control once off a Mac, where `cmd` is Control', () => {
    expect(shortcutKeys({ key: '`', modifiers: ['ctrl', 'cmd'] }, false)).toEqual(['Ctrl', '`']);
  });

  it('reads keys pressed together, and a plus as a key', () => {
    expect(shortcutKeys({ key: 'ArrowUp+ArrowDown', modifiers: ['option'] }, true)).toEqual(['⌥', '↑', '↓']);
    expect(shortcutKeys('cmd++', true)).toEqual(['⌘', '+']);
  });

  it('has the browser’s names for a screen reader', () => {
    expect(ariaShortcut('cmd+shift+p', true)).toBe('Shift+Meta+P');
    expect(ariaShortcut({ key: 'ArrowUp', modifiers: ['cmd', 'option'] }, false)).toBe('Alt+Control+ArrowUp');
  });
});
