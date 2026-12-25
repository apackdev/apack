// The quiet line under a reply: what its turn took, as far as its agent said
import { afterEach, expect, it } from 'vitest';
import { mount, unmountAll } from '@apackdev/sdk/testing/fe';
import TurnUsage from '../../../src/extensions/blocks/display/TurnUsage.vue';
import { formatCost, formatTokens } from '../../../src/features/agents/words.ts';

afterEach(unmountAll);

const START = new Date(2026, 2, 30, 12).getTime();
const lineOf = async (turn: Record<string, unknown>) => (await mount(TurnUsage, turn)).textContent!.trim();

it('says what was read and how much of it came from the cache, what was written, how long it took and what it cost', async () => {
  const usage = { input: 1400, output: 1200, cacheRead: 10_000, cacheWrite: 1000 };
  expect(await lineOf({ usage, cost: 0.34, startedAt: START, endedAt: START + 34_000 })).toBe(
    `${formatTokens(12_400)} tokens read (${formatTokens(10_000)} from the cache) · ${formatTokens(1200)} written · 34 s · ${formatCost(0.34)}`,
  );
});

it('says nothing of a cost its agent told nothing of, nor of a cache nothing came from', async () => {
  expect(await lineOf({ usage: { input: 950, output: 12, cacheRead: 0 }, startedAt: START, endedAt: START + 1200 })).toBe(
    '950 tokens read · 12 written · 1.2 s',
  );
});

it('says that a turn was free where its agent says so', async () => {
  expect(await lineOf({ cost: 0 })).toBe(formatCost(0));
});

it('says how long a turn went on that ended before its agent counted', async () => {
  expect(await lineOf({ startedAt: START, endedAt: START + 94_000 })).toBe('1 min 34 s');
});

it('takes no room while there is nothing to say', async () => {
  const root = await mount(TurnUsage, { startedAt: START });
  expect(root.childElementCount).toBe(0);
});
