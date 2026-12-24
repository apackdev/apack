import { formatTime } from '@apackdev/ui/format';
import { describe, expect, it } from 'vitest';
import { cronOf, nextRun, problemWithCron, scheduleInWords, scheduleOf, type Schedule } from '#features/flows/model/schedule.ts';

/** A time as the kit writes it, which a schedule has to do too: `9:00 AM` in one country, `09:00` in another */
const at = (hour: number, minute: number): string => formatTime(new Date(2026, 11, 23, hour, minute));

describe('a schedule', () => {
  it.each<[Schedule, string, string]>([
    [{ every: 'seconds', count: 1 }, '* * * * * *', 'Every second'],
    [{ every: 'seconds', count: 7 }, '*/7 * * * * *', 'Every 7 seconds'],
    [{ every: 'minutes', count: 1 }, '* * * * *', 'Every minute'],
    [{ every: 'minutes', count: 15 }, '*/15 * * * *', 'Every 15 minutes'],
    [{ every: 'hour', minute: 5 }, '5 * * * *', 'Every hour at :05'],
    [{ every: 'day', hour: 9, minute: 0, days: [] }, '0 9 * * *', `Every day at ${at(9, 0)}`],
    [{ every: 'day', hour: 9, minute: 30, days: [1, 2, 3, 4, 5] }, '30 9 * * 1,2,3,4,5', `Every weekday at ${at(9, 30)}`],
    [{ every: 'day', hour: 18, minute: 0, days: [0] }, '0 18 * * 0', `Every Sunday at ${at(18, 0)}`],
    [{ every: 'day', hour: 7, minute: 0, days: [1, 3, 0] }, '0 7 * * 0,1,3', `Every Monday, Wednesday and Sunday at ${at(7, 0)}`],
    [{ every: 'month', day: 31, hour: 0, minute: 0 }, '0 0 31 * *', `On day 31 of every month at ${at(0, 0)}`],
  ])('%j is %s', (schedule, cron, words) => {
    expect(cronOf(schedule)).toBe(cron);
    expect(cronOf(scheduleOf(cron))).toBe(cron);
    expect(scheduleOf(cron).every).toBe(schedule.every);
    expect(scheduleInWords(cron)).toBe(words);
  });

  it('is the same however its days are written', () => {
    expect(scheduleInWords('0 9 * * 1-5')).toBe(`Every weekday at ${at(9, 0)}`);
    expect(scheduleInWords('0 0 9 * * 6,7')).toBe(`Every weekend at ${at(9, 0)}`);
    expect(scheduleOf('0 9 * * 0-6')).toEqual({ every: 'day', hour: 9, minute: 0, days: [0, 1, 2, 3, 4, 5, 6] });
  });

  it.each(['0 9-17 * * *', '*/5 9 * * *', '0 9 1 1 *', '0 9 1 * 1', '5,35 * * * *', '10 */5 * * * *', '0 9 * * MON', '0 9 * *'])(
    '%s is kept as it was written',
    (cron) => {
      expect(scheduleOf(cron)).toEqual({ every: 'custom', cron });
      expect(cronOf(scheduleOf(cron))).toBe(cron);
    },
  );
});

describe('an expression', () => {
  it('that says no schedule is refused with the reason', () => {
    expect(problemWithCron('0 9 * * 1-5')).toBeUndefined();
    expect(problemWithCron('0 25 * * *')).toBe('The hour must be from 0 to 23, not 25');
    expect(problemWithCron('soon')).toBe('A cron expression has five or six parts');
    expect(problemWithCron('0 0 31 2 *')).toBe('It never runs');
  });

  it('says when it comes next, in the time of this computer', () => {
    const friday = new Date(2026, 11, 25, 9, 0).getTime();
    expect(nextRun('0 9 * * 1-5', friday - 1)).toBe(friday);
    expect(nextRun('0 9 * * 1-5', friday)).toBe(new Date(2026, 11, 28, 9, 0).getTime());
    expect(nextRun('*/30 * * * * *', friday + 1)).toBe(friday + 30_000);
    expect(nextRun('soon', friday)).toBeUndefined();
  });
});
