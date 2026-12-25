// What a reply costs the store as it is written, in reads and writes counted at the engine: a tool what that tool is, a
// piece of text what that piece is, and its end what there is to put together.
import { expect, it, vi } from 'vitest';
import { createReply } from '#features/agents/be/reply.ts';
import { addSession, addTurn, turnById } from '#features/agents/be/repository.ts';
import { query, transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { blocksOf } from '#features/threads/be/repository/blocks.ts';
import { threadCommands, chatQueries } from '#features/threads/be/repository/index.ts';
import { enforceWriterUnits, measureStorage } from '../../../storage-work.ts';

function begin() {
  const turn = transact(() => {
    const { id: thread } = threadCommands.create({ topic: 'Writer', instructions: '' });
    return addTurn({ thread, session: addSession({ thread, provider: 'codex' }), state: 'running', requests: [] });
  });
  return { reply: createReply(turnById(turn)!), messageId: () => turnById(turn)!.reply! };
}

type Work = ReturnType<typeof measureStorage>['work'];
const counters = ['readCalls', 'readOps', 'units', 'writeOps'] as const;
type Budget = Pick<Work, (typeof counters)[number]>;

function checkWork(name: string, work: Work, budget: Budget) {
  for (const key of counters) expect(work[key], `${name} ${key}`).toBeLessThanOrEqual(budget[key]);
  if (budget.writeOps) expect(work.writeOps, name).toBeGreaterThan(0);
}

it.each([10, 50, 100])('keeps %i tools in order through a question and a late result', (size) => {
  using _units = enforceWriterUnits();
  const { reply, messageId } = begin();
  const tools = Array.from({ length: size }, (_, i) => ({ id: `tool-${i}`, tool: 'Read', summary: `file-${i}.ts` }));
  const input = (path: string) => ({ path, context: 'x'.repeat(1024) });
  for (const { id, ...tool } of tools) reply.use(id, { ...tool, status: 'running', details: { input: input(tool.summary) } });
  const id = messageId();

  const measure = (phase: string, run: () => void, budget: Budget) => checkWork(`tools.${phase}-${size}`, measureStorage(run).work, budget);
  const check = (state: 'streaming' | 'waiting' | 'done', output: string) => {
    const blocks = blocksOf(id);
    expect(blocks).toMatchObject([{ type: 'tool-activity', props: { state } }]);
    expect(blocks[0]!.props).not.toHaveProperty('entryDetails');
    const { entries, blockId } = blocks[0]!.props;
    const left = state === 'done' ? 'ok' : 'running';
    expect(entries).toMatchObject(tools.map((tool, i) => ({ ...tool, status: i > 0 ? left : 'ok' })));
    expect(chatQueries.entryDetails(blockId as IdOf)).toEqual(
      Object.fromEntries(tools.map((tool, i) => [tool.id, { input: input(tool.summary), ...(i === 0 && { output }) }])),
    );
  };
  const result = (output: string) => reply.use('tool-0', { status: 'ok', details: { output } });
  measure('result', () => result('first'), { readCalls: 2, readOps: 3, units: 1, writeOps: 1 });
  check('streaming', 'first');
  measure('pause', () => reply.pause(), { readCalls: 7, readOps: 8, units: 2, writeOps: 3 });
  measure('late result', () => result('again'), { readCalls: 4, readOps: 5, units: 2, writeOps: 2 });
  check('waiting', 'again');
  measure('answer', () => reply.goOn(), { readCalls: 1, readOps: 2, units: 1, writeOps: 1 });
  check('streaming', 'again');
  measure('end', () => reply.end({ outcome: 'done' }), {
    readCalls: 4 * size + 11,
    readOps: 7 * size + 13,
    units: size + 1,
    writeOps: 3 * size + 2,
  });
  check('done', 'again');
  expect(query('ToolEntry').ids()).toEqual([]);
});

it('folds the 32nd piece of a text, and has the last one found once it is over', ({ onTestFinished }) => {
  using _units = enforceWriterUnits();
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { reply, messageId } = begin();
  // Its message is there with the first thing it does
  reply.use('tool', { tool: 'Read', summary: 'a.ts', status: 'ok' });
  const id = messageId();
  const total = { readCalls: 0, readOps: 0, units: 0, writeOps: 0 };
  const measure = (run: () => void) => {
    const { work } = measureStorage(run);
    for (const key of counters) total[key] += work[key];
    return work;
  };

  const append = { readCalls: 4, readOps: 5, units: 1, writeOps: 2 };
  const fold = { readCalls: 72, readOps: 138, units: 1, writeOps: 67 };
  let expected = '';
  const pieces = () => query('MessageText').ids();
  for (let i = 1; i <= 33; i++) {
    const part = i === 33 ? 'finalword' : `chunk${i} `;
    expected += part;
    const work = measure(() => {
      reply.say(part, 'words');
      vi.advanceTimersByTime(250);
    });
    checkWork(`text.append-${i}`, work, i === 32 ? fold : append);
    if (i < 31) continue;
    expect(chatQueries.messageById(id)?.text).toBe(expected);
    expect(pieces()).toHaveLength(i % 32);
  }
  expect(chatQueries.searchMessages('finalword')).toEqual([]);
  const completedAt = Date.now();
  reply.end({ outcome: 'done' });
  // All of it together, so that a cheaper fold can't hide what it moved to the other pieces
  checkWork('text.all', { ...total } as Work, { readCalls: 200, readOps: 298, units: 33, writeOps: 131 });
  expect(pieces()).toEqual([]);
  expect(query.ids(id).outEdges('has_message_text', 'MessageText')).toEqual([]);
  expect(query.ids(id).pickOne(['text', 'responseTimestamp'] as const)).toMatchObject({ text: expected, responseTimestamp: completedAt });
  expect(chatQueries.searchMessages('finalword')).toMatchObject([{ messageId: id, sender: 'assistant' }]);
});
