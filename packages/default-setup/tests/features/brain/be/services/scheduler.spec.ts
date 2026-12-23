// How long a schedule waits. It names a time of day, while the app's clock counts only the time the computer is awake.
import { describe, expect, it } from 'vitest';
import { armDelayFor, nextScheduleAt } from '#features/brain/be/services/scheduler.ts';

const HOUR = 3_600_000;

/** Arms as the flow does, on a clock that counts awake time only, and answers the time of day the schedule fired */
function firesAt(target: number, start: number, sleep: { at: number; for: number }): number {
  let now = start;
  while (now < target) {
    const wakesAt = now + armDelayFor(target, now);
    const sleptThrough = now <= sleep.at && wakesAt > sleep.at;
    now = sleptThrough ? wakesAt + sleep.for : wakesAt;
  }
  return now;
}

describe('a schedule', () => {
  it('fires on time when the computer slept through part of the wait', () => {
    const start = Date.UTC(2026, 0, 1, 1);
    const target = Date.UTC(2026, 0, 1, 9);

    expect(firesAt(target, start, { at: start + HOUR, for: 6 * HOUR })).toBeLessThanOrEqual(target + 60_000);
  });

  it('fires within a minute of waking when it came due during sleep', () => {
    const start = Date.UTC(2026, 0, 1, 1);
    const woke = start + HOUR + 10 * HOUR;

    expect(firesAt(Date.UTC(2026, 0, 1, 9), start, { at: start + HOUR, for: 10 * HOUR })).toBeLessThanOrEqual(woke + 60_000);
  });

  it('waits no longer than it has to, and never less than a tick', () => {
    expect(armDelayFor(1_500, 1_000)).toBe(500);
    expect(armDelayFor(1_000, 1_000)).toBe(1);
  });

  it('has no next time for an expression that is not one', () => {
    expect(nextScheduleAt('not a schedule', 0)).toBeNull();
  });
});
