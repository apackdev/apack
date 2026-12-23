// What a person sees of what the agents took: over the last days, by agent and by thread, with a cost only where an
// agent said one
import { afterEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { system } from '@apackdev/state';
import { fakeSettings, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import { byRole, mount, unmountAll } from '@apackdev/sdk/testing/fe';
import { formatDate } from '@apackdev/ui/format';
import Usage from '#features/agents/fe/usage.vue';
import { marksTo } from '#features/agents/fe/usage/scale.ts';
import { formatCost, formatTokens } from '#features/agents/words.ts';
import { usageOf, type AgentTurn } from '#features/agents/be/usage.ts';
import type { UsageReport } from '#features/agents/be/views.ts';
import type { EARS } from '#generated/ears.ts';

afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

const NOON = new Date(2026, 2, 30, 12).getTime();
const turn = (thread: string, agent: string, more: Partial<AgentTurn> = {}): AgentTurn => ({
  thread: thread as EARS.EntityId,
  agent,
  ref: `${Math.random()}`,
  startedAt: NOON,
  usage: { input: 1000, output: 500, cacheRead: 9000 },
  ...more,
});

/** Opens the page over these turns, and answers what came of it */
async function open(turns: AgentTurn[], names: Record<string, { name?: string }> = {}) {
  vi.useFakeTimers({ now: NOON, toFake: ['Date'] });
  const asked: number[] = [];
  const opened: unknown[] = [];
  let had = turns;
  let answer: () => void = () => {};
  const report = (today: number): UsageReport => {
    const { threads, ...usage } = usageOf(had, today);
    return { ...usage, threads: threads.map((sum) => ({ ...sum, topic: `About ${sum.thread}`, shortCode: 'THR-1' })) };
  };
  const stateSystem = system({ side: 'window' });
  stateSystem.attach({ tell: () => {}, ask: () => () => {}, follow: () => ({ stop: () => {} }) });
  vi.spyOn(stateSystem, 'send').mockImplementation((_to, event) => void opened.push(event));
  stopFeTestRuntime();
  startFeTestRuntime({
    stateSystem,
    settings: fakeSettings({ features: { 'default-setup/agents': { agents: names } } }),
    client: {
      watchView: ({ view, args }, observer) => {
        if (view === 'agents') {
          observer({
            ok: true,
            commit: 1,
            value: [
              { id: 'claude-code', name: 'Claude Code' },
              { id: 'codex', name: 'Codex' },
            ],
          });
          return () => {};
        }
        const { today } = args as { today: number };
        asked.push(today);
        answer = () => observer({ ok: true, commit: 1, value: report(today) });
        answer();
        return () => {};
      },
    },
  });
  await mount(Usage);
  await nextTick();
  return {
    asked,
    opened,
    /** An agent has had one more turn */
    async has(more: AgentTurn) {
      had = [...had, more];
      answer();
      await nextTick();
      await nextTick();
    },
  };
}

/** A table's rows as they are read, by its caption */
function rows(caption: string): string[] {
  const table = [...document.querySelectorAll('table')].find((each) => each.caption?.textContent === caption)!;
  return [...table.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent!.trim()).join(' | '));
}
const columnsOf = () => [...document.querySelectorAll('label')].map((label) => label.textContent!.trim());

it('says so while no agent has worked', async () => {
  await open([]);
  expect(document.body.textContent).toContain('No agent has worked in the last 30 days');
});

it('says what each agent took by the name it has here, and which of them told no cost', async () => {
  await open([turn('a', 'claude-code', { cost: 0.5 }), turn('a', 'claude-code'), turn('b', 'codex')], { codex: { name: 'The other' } });
  expect(rows('What each agent took')).toEqual([
    `Claude Code | 2 | ${formatTokens(20_000)} | ${formatTokens(1000)} | ${formatCost(0.5)} for 1 of 2 turns`,
    `The other | 1 | ${formatTokens(10_000)} | 500 | Not reported`,
  ]);
  expect(document.body.textContent).toContain('as reported, for 1 of 3 turns');
});

it('offers no columns of costs where no agent told any', async () => {
  await open([turn('a', 'codex')]);
  expect(columnsOf()).toEqual(['Tokens', 'Turns']);
  expect(document.body.textContent).toContain('not reported by any agent');
  unmountAll();
  await open([turn('a', 'claude-code', { cost: 1 })]);
  expect(columnsOf()).toEqual(['Tokens', 'Cost', 'Turns']);
});

it('has the days as a table too, those on which an agent worked', async () => {
  await open([turn('a', 'codex'), turn('a', 'codex', { startedAt: new Date(2026, 2, 3, 9).getTime() })]);
  byRole('button', 'As a table').click();
  await nextTick();
  const took = `1 | ${formatTokens(10_000)} | 500 | Not reported`;
  expect(rows('What the agents took each day')).toEqual([`${formatDate(NOON)} | ${took}`, `${formatDate(new Date(2026, 2, 3))} | ${took}`]);
});

it('opens a thread, of which it lists the ones that took the most', async () => {
  const { opened } = await open(
    Array.from({ length: 12 }, (_, index) => turn(`Thread-${index}`, 'codex', { usage: { input: 100 - index, output: 0 } })),
  );
  expect(rows('What each thread took')).toHaveLength(10);
  byRole('button', 'Show all 12').click();
  await nextTick();
  expect(rows('What each thread took')).toHaveLength(12);
  byRole('button', 'Open THR-1 About Thread-11').click();
  expect(opened).toEqual([{ type: 'OPEN_ENTITY', id: 'Thread-11' }]);
});

it('goes on to the next day with the first turn of it', async () => {
  const page = await open([turn('a', 'codex')]);
  vi.setSystemTime(new Date(2026, 2, 31, 8));
  await page.has(turn('a', 'codex', { startedAt: Date.now() }));
  expect(page.asked).toEqual([new Date(2026, 2, 30).getTime(), new Date(2026, 2, 31).getTime()]);
  expect(rows('What each agent took')).toEqual([`Codex | 2 | ${formatTokens(20_000)} | ${formatTokens(1000)} | Not reported`]);
});

it('does not say that less than a cent is nothing', () => {
  expect(formatCost(0.004)).toBe(`<${formatCost(0.01)}`);
  expect(formatCost(0)).not.toContain('<');
});

it.each([
  { highest: 0, marks: [0, 1] },
  { highest: 7, marks: [0, 2, 4, 6, 8] },
  { highest: 0.3, marks: [0, 0.1, 0.2, 0.3] },
  { highest: 1, isWhole: true, marks: [0, 1] },
  { highest: 2_300_000, marks: [0, 1_000_000, 2_000_000, 3_000_000] },
])('marks an axis up to $highest at $marks', ({ highest, isWhole, marks }) => {
  expect(marksTo(highest, isWhole).map((mark) => Number(mark.toPrecision(3)))).toEqual(marks);
});
