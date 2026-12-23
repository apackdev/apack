// What turns took is summed in all, by day, by agent and by thread, and a cost is only ever what an agent said.
import { expect, it } from 'vitest';
import type { EARS } from '#generated/ears.ts';
import { usageOf, USAGE_DAYS, type AgentTurn } from '#features/agents/be/usage.ts';

const NOW = new Date(2026, 2, 30, 15, 20).getTime();
const at = (day: number, hour = 12, month = 2) => new Date(2026, month, day, hour).getTime();
const thread = (id: string) => id as EARS.EntityId;

const turns: AgentTurn[] = [
  // Read afresh, put in the cache and read from it are all read
  {
    thread: thread('a'),
    agent: 'claude-code',
    startedAt: at(30),
    usage: { input: 10, output: 5, cacheRead: 100, cacheWrite: 20 },
    cost: 0.25,
  },
  { thread: thread('a'), agent: 'claude-code', startedAt: at(28, 23), usage: { input: 1, output: 1 }, cost: 0.5 },
  { thread: thread('b'), agent: 'codex', startedAt: at(28, 0), usage: { input: 300, output: 40 } },
];

it('sums what was read and written, and what was in the cache', () => {
  expect(usageOf(turns, NOW).total).toEqual({ turns: 3, read: 431, cached: 100, written: 46, cost: 0.75, costed: 2 });
});

it('is by agent and by thread, the most tokens first', () => {
  const { agents, threads } = usageOf(turns, NOW);
  expect(agents.map(({ agent, turns: had, cost, costed }) => ({ agent, had, cost, costed }))).toEqual([
    { agent: 'codex', had: 1, cost: 0, costed: 0 },
    { agent: 'claude-code', had: 2, cost: 0.75, costed: 2 },
  ]);
  expect(threads.map(({ thread: id, turns: had }) => [id, had])).toEqual([
    ['b', 1],
    ['a', 2],
  ]);
});

it('has every one of the last days, by the clock on the wall', () => {
  const { days } = usageOf(turns, NOW);
  expect(days).toHaveLength(USAGE_DAYS);
  expect(new Date(days.at(-1)!.day)).toEqual(new Date(2026, 2, 30));
  // Over the night the clocks change too, each day is the one after
  expect(days.map(({ day }) => new Date(day).getDate())).toEqual(Array.from({ length: USAGE_DAYS }, (_, index) => index + 1));
  expect(days.every(({ day }) => new Date(day).getHours() === 0)).toBe(true);
  expect(days.slice(-3).map((day) => day.turns)).toEqual([2, 0, 1]);
});

it('counts no turn from before, and none that has not begun', () => {
  const others: AgentTurn[] = [
    { thread: thread('a'), agent: 'codex', startedAt: at(28, 23, 1), usage: { input: 9, output: 9 }, cost: 9 },
    { thread: thread('a'), agent: 'codex' },
  ];
  expect(usageOf(others, NOW).total.turns).toBe(0);
  expect(usageOf([{ ...others[0]!, startedAt: at(1, 0) }], NOW).days[0]!.turns).toBe(1);
});

it('counts a turn whose agent said nothing of what it took', () => {
  const [codex] = usageOf([{ thread: thread('a'), agent: 'codex', startedAt: at(30) }], NOW).agents;
  expect(codex).toEqual({ agent: 'codex', turns: 1, read: 0, cached: 0, written: 0, cost: 0, costed: 0 });
});

it('counts a turn once, of whichever threads hold it the one that had it', () => {
  const had: AgentTurn = { thread: thread('a'), agent: 'codex', ref: 't1', startedAt: at(30), usage: { input: 10, output: 5 } };
  const next: AgentTurn = { ...had, ref: 't2', startedAt: at(30, 13) };
  const copy: AgentTurn = { ...had, thread: thread('fork') };
  expect(usageOf([had, next, copy], NOW)).toMatchObject({ total: { turns: 2, read: 20 }, threads: [{ thread: 'a', turns: 2 }] });
  // Its thread was deleted, and what the agent did for it was done all the same
  expect(usageOf([copy], NOW).threads).toMatchObject([{ thread: 'fork', turns: 1 }]);
});
