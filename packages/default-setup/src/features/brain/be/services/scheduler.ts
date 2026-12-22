import { Cron } from 'croner';
import { createLogger } from '@apackdev/sdk/logger';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('scheduler');

/**
 * The longest one timer is armed for. A schedule names a time of day, and the app's clock stops counting while the
 * computer sleeps, so one timer spanning a night's sleep would fire that much late. A longer wait is made of these,
 * each reading the time of day again, so a schedule that came due during sleep fires within a minute of waking.
 */
export const MAX_ARM_DELAY_MS = 60_000;

/**
 * Pure cron calculation: returns the next timestamp (epoch ms) strictly after `afterMs` matching
 * `cronExpression`, or `null` if the expression is invalid or has no future occurrence.
 */
export function nextScheduleAt(cronExpression: string, afterMs: number): number | null {
  try {
    const job = new Cron(cronExpression, { paused: true });
    const next = job.nextRun(new Date(afterMs));
    return next ? next.getTime() : null;
  } catch (err) {
    logger.error(`Invalid schedule expression "${cronExpression}": ${errorMessage(err)}`);
    return null;
  }
}

/**
 * Returns the clamped positive millisecond delay for arming a timer toward `targetAt` from `now`.
 */
export function armDelayFor(targetAt: number, now: number): number {
  return Math.max(1, Math.min(targetAt - now, MAX_ARM_DELAY_MS));
}
