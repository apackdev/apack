import { describe, expect, it } from 'vitest';
import { createScheduler } from '#features/flows/run/scheduler.ts';
import { handClock, HOUR, MINUTE, SECOND } from '../../../_support/hand-clock.ts';

/** What a scheduler fired, and when */
function scheduled(start: string, schedules: Record<string, string>) {
  const time = handClock(start);
  const fired: string[] = [];
  const scheduler = createScheduler(time.clock, (key) => fired.push(`${key} ${time.shown()}`));
  const set = (next: Record<string, string>) => scheduler.set(new Map(Object.entries(next)));
  set(schedules);
  return { ...time, fired, scheduler, set, take: () => fired.splice(0) };
}

describe('a schedule', () => {
  it('fires each time it comes, at that time', () => {
    const run = scheduled('2026-12-23T08:58:30', { hourly: '0 * * * *', often: '*/20 * * * * *' });
    run.pass(MINUTE);
    expect(run.take()).toEqual(['often 23 08:58:40', 'often 23 08:59:00', 'often 23 08:59:20']);
    run.pass(MINUTE);
    expect(run.take()).toEqual(['often 23 08:59:40', 'hourly 23 09:00:00', 'often 23 09:00:00', 'often 23 09:00:20']);
  });

  it('days away fires at its time, not a minute late', () => {
    const run = scheduled('2026-12-23T10:00', { monthly: '30 9 1 * *' });
    run.pass(8 * 24 * HOUR);
    expect(run.fired).toEqual([]);
    run.pass(24 * HOUR);
    expect(run.fired).toEqual(['monthly 1 09:30:00']);
  });

  it('that came while the computer slept fires once, within a minute of its waking', () => {
    const run = scheduled('2026-12-23T08:30', { hourly: '0 * * * *' });
    run.pass(10 * MINUTE);
    run.sleep(5 * HOUR);
    expect(run.fired).toEqual([]);
    run.pass(MINUTE);
    expect(run.take()).toEqual(['hourly 23 13:41:00']);
    run.pass(HOUR);
    expect(run.take()).toEqual(['hourly 23 14:00:00']);
  });

  it('goes by the computer’s clock when that is set back', () => {
    const run = scheduled('2026-12-23T12:30', { hourly: '0 * * * *' });
    run.setTime('2026-12-23T08:58');
    run.pass(5 * MINUTE);
    expect(run.fired).toEqual(['hourly 23 09:00:00']);
  });

  it('that says nothing, or never comes, fires never', () => {
    const run = scheduled('2026-12-23T08:30', { nonsense: 'at nine', never: '0 0 31 2 *' });
    expect(run.timers()).toBe(0);
  });
});

describe('setting the schedules', () => {
  it('has those run and no others, and what did not change goes on as it was', () => {
    const run = scheduled('2026-12-23T08:58', { a: '0 * * * *', b: '0 * * * *', c: '0 * * * *' });
    // It is past nine by the clock, and no timer has seen it yet
    run.sleep(3 * MINUTE);
    run.set({ a: '0 * * * *', b: '30 * * * *', d: '0 * * * *' });
    run.pass(MINUTE);
    expect(run.take()).toEqual(['a 23 09:01:00']);
    run.pass(HOUR);
    expect(run.take()).toEqual(['b 23 09:30:00', 'a 23 10:00:00', 'd 23 10:00:00']);
  });

  it('waits on one timer, and on none once there is nothing to wait for', () => {
    const run = scheduled('2026-12-23T08:58', { a: '0 * * * *', b: '*/5 * * * * *' });
    run.pass(30 * SECOND);
    expect(run.timers()).toBe(1);
    run.scheduler.stop();
    expect(run.timers()).toBe(0);
    run.set({ a: '0 * * * *' });
    expect(run.timers()).toBe(1);
    run.set({});
    expect(run.timers()).toBe(0);
  });
});
