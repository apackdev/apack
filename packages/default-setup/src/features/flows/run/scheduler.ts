// The clock behind flows that run on a schedule.
import { nextRun } from '../model/schedule.ts';

/** What the time is, and something to run later: the app's clock, or one a spec moves by hand */
export interface FlowClock {
  now(): number;
  /** Calls `run` after this long, unless what it returns is called first */
  after(ms: number, run: () => void): () => void;
}

export const realClock: FlowClock = {
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

/** The longest it waits without looking at the time. A timer stands still while the computer sleeps, and the time does not */
const LONGEST_WAIT = 60_000;

export interface Scheduler {
  /** Has these schedules run from now on, each an expression by a key of its own, and no others */
  set(schedules: ReadonlyMap<string, string>): void;
  stop(): void;
}

/**
 * Calls `fire` with a schedule's key each time it comes. One that came more than once while the computer slept fires once, as
 * it wakes.
 */
export function createScheduler(clock: FlowClock, fire: (key: string) => void): Scheduler {
  const waiting = new Map<string, { cron: string; at: number }>();
  /** When it last looked at the time */
  let looked = 0;
  let disarm: (() => void) | undefined;

  function arm(): void {
    disarm?.();
    disarm = undefined;
    looked = clock.now();
    if (waiting.size === 0) return;
    const next = Math.min(...[...waiting.values()].map(({ at }) => at));
    disarm = clock.after(Math.max(1, Math.min(next - looked, LONGEST_WAIT)), wake);
  }

  function wake(): void {
    const now = clock.now();
    const due = [...waiting].filter(([, { at }]) => at <= now);
    // Where the computer's clock was set back, what was hours away may come sooner
    for (const [key, { cron }] of now < looked ? waiting : due) wait(key, cron, now);
    arm();
    for (const [key] of due) fire(key);
  }

  function wait(key: string, cron: string, now: number): void {
    const at = nextRun(cron, now);
    if (at === undefined) waiting.delete(key);
    else waiting.set(key, { cron, at });
  }

  return {
    set(schedules) {
      for (const key of waiting.keys()) if (!schedules.has(key)) waiting.delete(key);
      for (const [key, cron] of schedules) if (waiting.get(key)?.cron !== cron) wait(key, cron, clock.now());
      arm();
    },
    stop() {
      waiting.clear();
      arm();
    },
  };
}
