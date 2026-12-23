import { expect, it, vi } from 'vitest';
import { EARS, query } from '#generated/ears.ts';
import { repository } from '#generated/repository.ts';
import { services } from '#generated/services.ts';
import { createStreamWriter } from '../../../../src/content/actions/claude-code/_helpers/stream-writer.ts';
import { createToolActivityWriter } from '../../../../src/content/actions/claude-code/_helpers/tool-activity-writer.ts';
import { enforceWriterUnits, measureStorage, recordStorageWork } from '../../../storage-work.ts';

function reply() {
  const threadId = repository.threadCommands.create({ topic: 'Writer', instructions: '' }).id;
  return repository.chatCommands.addMessage({ threadId, text: '', sender: 'assistant' }).id;
}

type Work = ReturnType<typeof measureStorage>['work'];
const counters = ['readCalls', 'readOps', 'units', 'writeOps'] as const;
type Budget = Pick<Work, (typeof counters)[number]>;
const noWork = { readCalls: 0, readOps: 0, units: 0, writeOps: 0 };

function checkWork(name: string, work: Work, budget: Budget) {
  for (const key of counters) expect(work[key], `${name} ${key}`).toBeLessThanOrEqual(budget[key]);
  if (budget.writeOps) expect(work.writeOps, name).toBeGreaterThan(0);
}

it.each([10, 50, 100])('keeps %i tools in order through a permission pause and a late result', (size) => {
  const id = reply();
  using _units = enforceWriterUnits();
  const writer = createToolActivityWriter(services, id);
  const tools = Array.from({ length: size }, (_, i) => ({ id: `tool-${i}`, tool: 'Read', summary: `file-${i}.ts` }));
  const input = (path: string) => ({ path, context: 'x'.repeat(1024) });
  for (const tool of tools) writer.append({ ...tool, status: 'running', details: { input: input(tool.summary) } });

  const measure = (phase: string, run: () => void, budget: Budget) => {
    const name = `writer.${phase}-${size}`;
    const { work } = measureStorage(run);
    checkWork(name, work, budget);
    recordStorageWork(name, work);
  };
  // The writer mutates running entries at finalisation. Derive expectations from the original
  // summaries and fresh input objects, and check the hover separately from the visible rows.
  const check = (state: 'streaming' | 'done', output: string) => {
    const blocks = repository.chatQueries.blocksOf(id);
    expect(blocks).toMatchObject([{ type: 'tool-activity', props: { state } }]);
    expect(blocks[0]!.props).not.toHaveProperty('entryDetails');
    const { entries, blockId } = blocks[0]!.props;
    expect(entries).toEqual(
      tools.map((tool, i) => ({
        ...tool,
        status: state === 'streaming' && i > 0 ? 'running' : 'ok',
      })),
    );
    expect(repository.chatQueries.entryDetails(blockId as EARS.EntityId)).toEqual(
      Object.fromEntries(tools.map((tool, i) => [tool.id, { input: input(tool.summary), ...(i === 0 && { output }) }])),
    );
  };
  const result = (output: string) => writer.update('tool-0', { status: 'ok', details: { output } });
  measure('open', () => result('first'), { readCalls: 2, readOps: 3, units: 1, writeOps: 1 });
  check('streaming', 'first');

  // At a permission prompt finalise settles the remaining running entries and folds the block.
  // A replay costs nothing. One approved result currently rebuilds every entry before the next fold.
  measure('pause', () => writer.finalise('done'), {
    readCalls: 4 * size + 11,
    readOps: 7 * size + 13,
    units: size + 1,
    writeOps: 3 * size + 2,
  });
  check('done', 'first');
  measure('duplicate', () => writer.append({ ...tools[0]!, status: 'running' }), noWork);
  check('done', 'first');
  measure('resume', () => result('resumed'), {
    readCalls: 5 * size + 2,
    readOps: 6 * size + 3,
    units: size + 1,
    writeOps: 2 * size + 1,
  });
  check('done', 'resumed');
  measure('finalise', () => writer.finalise('done'), {
    readCalls: 2 * size + 9,
    readOps: 4 * size + 11,
    units: 1,
    writeOps: 2 * size + 2,
  });
  check('done', 'resumed');
  expect(query(EARS.Entity.ToolEntry).ids()).toEqual([]);
  expect(measureStorage(() => writer.finalise('done')).work).toMatchObject(noWork);
});

it('folds the 32nd append and makes the last segment searchable at finalisation', ({ onTestFinished }) => {
  const id = reply();
  using _units = enforceWriterUnits();
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const writer = createStreamWriter(services, id, { durableMs: 1, intervalMs: 1 });
  const turn = { ...noWork, readResponseBytes: 0 };
  const measure = (run: () => void) => {
    const { work } = measureStorage(run);
    for (const key of counters) turn[key] += work[key];
    turn.readResponseBytes += work.readResponseBytes;
    return work;
  };

  const append = { readCalls: 4, readOps: 5, units: 1, writeOps: 2 };
  const fold = { readCalls: 72, readOps: 138, units: 1, writeOps: 67 };
  let expected = '';
  const segments = () => query(EARS.Entity.MessageText).ids();
  for (let i = 1; i <= 33; i++) {
    const part = i === 33 ? 'finalword' : `chunk${i} `;
    expected += part;
    const work = measure(() => {
      writer.push(part);
      vi.advanceTimersByTime(1);
    });
    const name = `text.append-${i}`;
    checkWork(name, work, i === 32 ? fold : append);
    if (i < 31) continue;
    recordStorageWork(name, work);
    expect(repository.chatQueries.messageById(id)?.text).toBe(expected);
    expect(segments()).toHaveLength(i % 32);
  }
  expect(repository.chatQueries.searchMessages('finalword')).toEqual([]);
  const completedAt = Date.now();
  const final = measure(() => writer.finalize());
  checkWork('text.finalise', final, { readCalls: 6, readOps: 9, units: 1, writeOps: 3 });
  recordStorageWork('text.finalise', final);
  // The same turn, excluding all verification reads. A cheaper fold must not hide cost on other appends.
  checkWork('text.turn', turn, { readCalls: 206, readOps: 307, units: 34, writeOps: 134 });
  recordStorageWork('text.turn', turn);
  expect(segments()).toEqual([]);
  expect(query.ids(id).outEdges(EARS.RelKind.HAS_MESSAGE_TEXT, EARS.Entity.MessageText)).toEqual([]);
  expect(query.ids(id).pickOne(['text', 'responseTimestamp'] as const)).toMatchObject({ text: expected, responseTimestamp: completedAt });
  expect(repository.chatQueries.searchMessages('finalword')).toMatchObject([{ messageId: id, sender: 'assistant' }]);
});
