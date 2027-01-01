// Why nothing comes of a turn for now, as Claude Code says it.
import type { TurnDelay } from '../../types.ts';
import type { RetryLine } from './protocol.ts';

/** The limits of a plan, as the CLI calls them to its user. It has more */
const LIMITS: Partial<Record<string, string>> = {
  five_hour: 'session limit',
  seven_day: 'weekly limit',
  seven_day_opus: 'Opus limit',
  seven_day_sonnet: 'Sonnet limit',
};

/** What it waits for before it asks its model again */
export function delayOf({ retry_delay_ms: wait, error_status: status, usage_limit: limit }: RetryLine): TurnDelay {
  if (!limit) return { kind: 'retry', ...(status !== null && { status }), at: Date.now() + wait };
  const which = LIMITS[limit.rate_limit_type ?? ''];
  return { kind: 'limit', ...(which && { which }), until: limit.resets_at * 1000 };
}
