/** The CLI's `result` line, which is how a turn says it is over */

import type { ResultLine } from '#features/code/be/services/claude-code/types.ts';

export interface TurnResult {
  sessionId: string;
  text: string;
  totalCostUsd: number;
  durationMs: number;
  /** What failed, where the CLI ended the turn as an error; undefined for one that succeeded */
  error?: string;
}

/** Read from the line itself, since `handle.result` rejects for a turn that failed and takes the cost with it */
export function readTurnResult(line: ResultLine): TurnResult {
  const failed = line.subtype != null && line.subtype !== 'success';
  return {
    sessionId: line.session_id ?? '',
    text: line.result ?? '',
    totalCostUsd: line.total_cost_usd || sumModelUsageCost(line.modelUsage),
    durationMs: line.duration_ms ?? 0,
    ...(failed && { error: Array.isArray(line.errors) ? line.errors.join('; ') : `CLI error: ${line.subtype}` }),
  };
}

/** The cost of a turn from what each of its models cost, which some results give instead of the total */
function sumModelUsageCost(modelUsage: unknown): number {
  if (!modelUsage || typeof modelUsage !== 'object') return 0;
  let total = 0;
  for (const entry of Object.values(modelUsage)) {
    if (typeof entry?.costUSD === 'number') total += entry.costUSD;
  }
  return total;
}
