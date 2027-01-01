// What Codex says that its threads used, as its source has it where no recording shows it: how much of that is a turn's.
import { beforeEach, expect, it } from 'vitest';
import type { CodexNotification, TokenCounts } from '#features/agents/be/providers/codex/protocol.ts';
import { createTokenCounter, createUsageReader, type Used, type UsageReader } from '#features/agents/be/providers/codex/usage.ts';

/** What so many answers take: each is a word long, and told 120 tokens, 20 of them from the cache */
const answers = (count: number): TokenCounts => ({
  totalTokens: 121 * count,
  inputTokens: 120 * count,
  cachedInputTokens: 20 * count,
  outputTokens: count,
  reasoningOutputTokens: 0,
});
const NOTHING = answers(0);
const window = (tokens: number, percentage: number) => ({ tokens, max: 200_000, percentage });

let reader: UsageReader;
beforeEach(() => {
  reader = createUsageReader();
});

const says = (threadId: string, notification: CodexNotification) => reader.read(threadId, notification);
const starts = (id: string, forkedFromId: string | null = null) =>
  says('', { method: 'thread/started', params: { thread: { id, forkedFromId } } });
const begins = (threadId: string, id: string, rootTurnId = id) =>
  says(threadId, { method: 'turn/started', params: { turn: { id, rootTurnId } } });
const ends = (threadId: string, id: string) => says(threadId, { method: 'turn/completed', params: { turn: { id, status: 'completed' } } });
const counts = (threadId: string, turnId: string, total: TokenCounts, last = answers(1)) =>
  says(threadId, { method: 'thread/tokenUsage/updated', params: { turnId, tokenUsage: { total, last, modelContextWindow: 200_000 } } });

/** What a turn is told that it used, once all of this was */
function toldOf(...used: Array<{ used: Used } | undefined>) {
  const told: unknown[] = [];
  const count = createTokenCounter({ usage: (usage) => told.push(usage) });
  for (const each of used) if (each) count(each.used);
  return told.at(-1);
}
const tokensOf = (count: number) => ({ input: 100 * count, output: count, cacheRead: 20 * count });

it('is nothing where it says the last count again, as the plan allows no more', () => {
  starts('thread');
  begins('thread', 'one');
  counts('thread', 'one', answers(1));
  ends('thread', 'one');
  begins('thread', 'two');
  expect(toldOf(counts('thread', 'two', answers(1)))).toEqual({ window: window(121, 0) });
});

it('is without the last answer of the turn before, which it says again as it opens the thread', () => {
  expect(counts('thread', 'over', answers(3))).toBeUndefined();
  begins('thread', 'one');
  expect(toldOf(counts('thread', 'one', answers(4)))).toMatchObject({ tokens: tokensOf(1) });
});

it('is an answer that was cut short as well, which it counts and does not call the last', () => {
  starts('thread');
  begins('thread', 'one');
  expect(toldOf(counts('thread', 'one', answers(1), NOTHING))).toMatchObject({ tokens: tokensOf(1) });
});

it('goes on from there where the thread no longer fits its model, of which it says no more than that it is full', () => {
  starts('thread');
  begins('thread', 'one');
  const used = [
    counts('thread', 'one', answers(2)),
    counts('thread', 'one', { ...NOTHING, totalTokens: 200_000 }, { ...NOTHING, totalTokens: 200_000 - 242 }),
  ];
  expect(toldOf(...used)).toEqual({ tokens: tokensOf(2), window: window(200_000, 100) });
  used.push(counts('thread', 'one', { ...answers(1), totalTokens: 200_121 }));
  expect(toldOf(...used)).toEqual({ tokens: tokensOf(3), window: window(121, 0) });
});

it('is the last answer alone where the thread is a copy of one that nobody said the count of', () => {
  starts('copy', 'a thread of another day');
  reader.copied('copy', 'a thread of another day');
  begins('copy', 'one');
  expect(toldOf(counts('copy', 'one', answers(8)), counts('copy', 'one', answers(9)))).toMatchObject({ tokens: tokensOf(2) });
});

it('says nothing of how full the thread is where Codex does not know how much its model can be told', () => {
  starts('thread');
  begins('thread', 'one');
  const tokenUsage = { total: answers(1), last: answers(1), modelContextWindow: null };
  const used = says('thread', { method: 'thread/tokenUsage/updated', params: { turnId: 'one', tokenUsage } });
  expect(toldOf(used)).toEqual({ tokens: tokensOf(1) });
});

it('is that of every agent which works for the turn, and says nothing of how full its thread is', () => {
  starts('thread');
  begins('thread', 'one');
  begins('agent', 'its', 'one');
  begins('agent of the agent', 'that of its', 'one');
  for (const [agent, turn] of [['agent', 'its'] as const, ['agent of the agent', 'that of its'] as const]) {
    expect(counts(agent, turn, answers(1))).toEqual({ by: 'thread', used: { tokens: { ...tokensOf(1), reasoning: 0 } } });
  }
  // One works on once the turn is over, and another begins to
  ends('thread', 'one');
  begins('thread', 'two');
  expect(counts('agent', 'its', answers(2))).toMatchObject({ by: 'thread', used: { tokens: tokensOf(1) } });
  begins('late', 'after it', 'one');
  expect(counts('late', 'after it', answers(1))?.by).toBe('late');
});
