import type { FlowClock } from '#features/flows/run/scheduler.ts';

/** A clock a spec moves by hand, at a time of this computer's own: `2026-12-23T09:00` */
export function handClock(start: string) {
  let now = new Date(start).getTime();
  let awake = 0;
  const timers = new Set<{ at: number; run: () => void }>();
  const clock: FlowClock = {
    now: () => now,
    after(ms, run) {
      const timer = { at: awake + ms, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
  };
  return {
    clock,
    /** Lets time pass, with what comes due on the way */
    pass(ms: number) {
      const end = awake + ms;
      for (;;) {
        const [next] = [...timers].filter(({ at }) => at <= end).sort((a, b) => a.at - b.at);
        if (!next) break;
        now += next.at - awake;
        awake = next.at;
        timers.delete(next);
        next.run();
      }
      now += end - awake;
      awake = end;
    },
    /** The computer sleeps: the time goes on, and timers stand still */
    sleep: (ms: number) => void (now += ms),
    /** Sets the computer's clock */
    setTime: (time: string) => void (now = new Date(time).getTime()),
    /** The time as the computer shows it: `23 09:00:00` */
    shown: () => {
      const date = new Date(now);
      const two = (number: number) => String(number).padStart(2, '0');
      return `${date.getDate()} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
    },
    timers: () => timers.size,
  };
}

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
