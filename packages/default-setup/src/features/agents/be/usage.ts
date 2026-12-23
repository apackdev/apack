// What turns took over the last days: in all, by day, by agent and by thread.
import type { EARS } from '#generated/ears.ts';
import type { Turn } from './types.ts';

/** How many days are looked back on, today among them */
export const USAGE_DAYS = 30;

/** A turn, and the agent that had it */
export interface AgentTurn extends Pick<Turn, 'thread' | 'usage' | 'cost' | 'startedAt'> {
  provider: string;
}

/** What some turns took together */
export interface UsageSum {
  turns: number;
  /** Tokens read, those the agent had in its cache among them */
  read: number;
  cached: number;
  written: number;
  /** In US dollars, what the agents said themselves. No price is worked out for an agent that says none */
  cost: number;
  /** The turns whose agent said what they cost. With none, there is no cost to tell */
  costed: number;
}

export interface Usage {
  total: UsageSum;
  /** Each day looked back on, the oldest first, those without a turn too. `day` is when it began */
  days: Array<UsageSum & { day: number }>;
  /** The most tokens first */
  agents: Array<UsageSum & { provider: string }>;
  threads: Array<UsageSum & { thread: EARS.EntityId }>;
}

/** The midnight a day began, `days` before the one that is now. A day is not always 24 hours long */
const dayBegan = (at: number, days = 0): number => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime();
};

/** Since when turns count */
export const usageSince = (now: number): number => dayBegan(now, USAGE_DAYS - 1);

function sumOf(turns: readonly AgentTurn[]): UsageSum {
  const sum: UsageSum = { turns: turns.length, read: 0, cached: 0, written: 0, cost: 0, costed: 0 };
  for (const { usage, cost } of turns) {
    const cached = usage?.cacheRead ?? 0;
    sum.read += (usage?.input ?? 0) + (usage?.cacheWrite ?? 0) + cached;
    sum.cached += cached;
    sum.written += usage?.output ?? 0;
    sum.cost += cost ?? 0;
    if (cost !== undefined) sum.costed++;
  }
  return sum;
}

const mostFirst = (a: UsageSum, b: UsageSum): number => b.read + b.written - (a.read + a.written) || b.turns - a.turns;

/** What the turns since `usageSince(now)` took. One counts on the day it began, and one that waits for its turn not yet */
export function usageOf(turns: readonly AgentTurn[], now: number): Usage {
  const since = usageSince(now);
  const counted = turns.filter(({ startedAt }) => startedAt !== undefined && startedAt >= since);
  const byDay = Map.groupBy(counted, ({ startedAt }) => dayBegan(startedAt!));
  return {
    total: sumOf(counted),
    days: Array.from({ length: USAGE_DAYS }, (_, index) => {
      const day = dayBegan(now, USAGE_DAYS - 1 - index);
      return { day, ...sumOf(byDay.get(day) ?? []) };
    }),
    agents: [...Map.groupBy(counted, ({ provider }) => provider)].map(([provider, had]) => ({ provider, ...sumOf(had) })).sort(mostFirst),
    threads: [...Map.groupBy(counted, ({ thread }) => thread)].map(([thread, had]) => ({ thread, ...sumOf(had) })).sort(mostFirst),
  };
}
