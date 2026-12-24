import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCount, formatDate, formatDateTime, formatDuration, formatRelativeTime, formatSize, formatTime } from '../src/format.ts';

const now = new Date(2026, 2, 12, 14, 5, 9);
const ago = (milliseconds: number) => new Date(now.getTime() - milliseconds);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

afterEach(() => void vi.restoreAllMocks());

/** Has a time written as on a machine with this language, in this time zone */
function machineIsIn(where: () => { language: string; timeZone?: string }) {
  const { DateTimeFormat } = Intl;
  return vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (_language, options) {
    const { language, timeZone } = where();
    return new DateTimeFormat(language, { ...options, timeZone });
  });
}

describe('a moment', () => {
  it('names the year only when it is another one', () => {
    expect(formatDate(now, now)).not.toContain('2026');
    expect(formatDate(new Date(2024, 2, 12), now)).toContain('2024');
  });

  it('writes seconds only when asked', () => {
    expect(formatTime(now)).not.toContain('09');
    expect(formatTime(now, { seconds: true })).toContain('09');
  });

  it.each([
    ['en-US', '9:05 AM'],
    ['de-DE', '09:05'],
  ])('writes the hour as it is written in %s', (language, written) => {
    machineIsIn(() => ({ language }));
    expect(formatTime(new Date(2026, 2, 12, 9, 5)).replace(/\s/g, ' ')).toBe(written);
  });

  it('is in the time zone the machine is in by then, which is asked once for all that is drawn at once', async () => {
    let timeZone = 'America/New_York';
    const asked = machineIsIn(() => ({ language: 'en-GB', timeZone }));
    const noon = '2026-03-12T12:00:00Z';
    expect([formatTime(noon), formatTime(noon)]).toEqual(['08:00', '08:00']);
    timeZone = 'Asia/Kathmandu';
    await Promise.resolve();
    expect([formatTime(noon), formatTime(noon)]).toEqual(['17:45', '17:45']);
    expect(asked).toHaveBeenCalledTimes(2);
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
    for (const at of [undefined, null, '', 'not a date']) {
      expect([formatDate(at), formatTime(at), formatDateTime(at), formatRelativeTime(at, now)]).toEqual(['', '', '', '']);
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
    [0, '<0.1 s'],
    [49, '<0.1 s'],
    [50, '0.1 s'],
    [665, '0.7 s'],
    [1234, '1.2 s'],
    [9_980, '10 s'],
    [59_400, '59 s'],
    [59_900, '1 min 0 s'],
    [65_000, '1 min 5 s'],
    [2 * HOUR + 3 * MINUTE, '2 h 3 min'],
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
