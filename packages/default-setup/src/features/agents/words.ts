// How what agents take is written, wherever it is shown
import { formatCount } from '@apackdev/ui/format';
import type { TurnUsage } from './be/types.ts';

const short = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

/** Tokens: `1.2M` */
export const formatTokens = (count: number): string => short.format(count);

/** US dollars: `$1.20`. Less than a cent is said to be that, rather than nothing */
export const formatCost = (cost: number): string => (cost > 0 && cost < 0.01 ? `<${money.format(0.01)}` : money.format(cost));

/** The turns a cost is told for, where that isn't all of them: `for 3 of 5 turns` */
export const partOf = ({ costed, turns }: { costed: number; turns: number }): string | undefined =>
  costed > 0 && costed < turns ? `for ${formatCount(costed)} of ${formatCount(turns, 'turn')}` : undefined;

/** What was read and what was written, each in its words: `12.4K tokens read (10K from the cache)`, `1.2K written` */
export function formatUsage({ input, output, cacheRead = 0, cacheWrite = 0 }: TurnUsage): string[] {
  const read = `${formatTokens(input + cacheRead + cacheWrite)} tokens read`;
  return [cacheRead > 0 ? `${read} (${formatTokens(cacheRead)} from the cache)` : read, `${formatTokens(output)} written`];
}
