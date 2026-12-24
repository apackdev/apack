import { expect, it, vi } from 'vitest';
import { boundEars, type EarsEngine } from '@apackdev/sdk/ears';
import { updateMessageToolEntry } from '#features/threads/be/services/chat.ts';
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { blocksOf } from '#features/threads/be/repository/blocks.ts';
import { threadCommands, chatCommands, chatQueries } from '#features/threads/be/repository/index.ts';
import { enforceWriterUnits, measureStorage, withQueryResults } from '../../../storage-work.ts';

// Count earlier entries that came back, including pickOne for an update by known ID.
function measure(entryRows: ReadonlySet<IdOf>, run: () => void) {
  const picked = { priorBatches: 0, priorEntryIds: 0, priorFieldJsonBytes: 0, entryEdges: 0 };
  const { work } = withQueryResults(
    {
      rows(rows) {
        const before = picked.priorEntryIds;
        for (const { id, ...values } of rows) {
          if (!entryRows.has(id as IdOf)) continue;
          picked.priorEntryIds++;
          picked.priorFieldJsonBytes += Buffer.byteLength(JSON.stringify(values));
        }
        if (picked.priorEntryIds > before) picked.priorBatches++;
      },
      edges(edges) {
        for (const edge of edges) if (edge.kind === 'has_entry') picked.entryEdges++;
      },
    },
    () => measureStorage(run),
  );
  return { ...picked, ...work };
}

it.each([10, 50, 100])('appends %i distinct tools and patches one in place', (size) => {
  const threadId = threadCommands.create({ topic: 'Tools', instructions: '' }).id as IdOf;
  const { id: messageId } = chatCommands.addMessage({ threadId, text: '', sender: 'assistant' });
  const blockId = chatCommands.writeMessageBlock({
    messageId,
    block: { type: 'tool-activity', props: { state: 'streaming' } },
  })!;
  const entries = Array.from({ length: size }, (_, i) => ({
    id: `tool-${i}`,
    tool: 'Read',
    summary: `file-${i}.ts`,
    status: 'running' as const,
  }));
  const entryRows = new Set<IdOf>();
  const input = (path: string) => ({ path, context: 'x'.repeat(1024) });
  using _units = enforceWriterUnits();
  const append = measure(entryRows, () => {
    for (const entry of entries) {
      const row = updateMessageToolEntry(blockId, { ...entry, details: { input: input(entry.summary) } });
      if (!row) throw new Error(`No row returned for ${entry.id}`);
      entryRows.add(row);
    }
  });
  expect(entryRows.size).toBe(size);
  const displayed = () => blocksOf(messageId)[0]!.props.entries;
  // Calibrate the same production childrenOf / rowsByIdOf path used by append.
  const assembled = measure(entryRows, () => expect(displayed()).toMatchObject(entries));
  expect(assembled).toMatchObject({ priorBatches: 1, priorEntryIds: size, entryEdges: size });

  // Exercise both counters independently so a broken probe cannot report a free append.
  const control = measure(entryRows, () => {
    const edges = query.ids(blockId).outEdges('has_entry', 'ToolEntry');
    query.ids(edges.map((edge) => edge.target)).pick(['entryId']);
  });
  expect(control).toMatchObject({ priorBatches: 1, priorEntryIds: size, entryEdges: size });
  expect(control.priorFieldJsonBytes).toBeGreaterThan(0);
  const direct = measure(entryRows, () => query.ids([...entryRows]).pick(['entryId']));
  const chained = () => query.ids([...entryRows]).limit(size);
  expect(measure(entryRows, () => chained().pick(['entryId']))).toEqual(direct);
  expect(direct.priorEntryIds).toBe(size);
  const full = measure(entryRows, () => chained().pickAll());
  expect(full.priorEntryIds).toBe(size);
  expect(full.priorFieldJsonBytes).toBeGreaterThan(1024 * size);
  expect(full.readResponseBytes).toBeGreaterThan(direct.readResponseBytes + 1024 * size);
  const single = measure(entryRows, () => chained().pickOne(['entryId']));
  expect(single).toMatchObject({ priorBatches: 1, priorEntryIds: 1, readCalls: 1 });
  expect(single.readResponseBytes).toBeLessThan(direct.readResponseBytes);

  // At most one pass over prior rows and two over their edges per append. An indexed
  // lookup can remove both passes. Pulling full details into the batch exceeds the byte budget.
  const prior = (size * (size - 1)) / 2;
  expect(append.priorEntryIds).toBeLessThanOrEqual(prior);
  expect(append.entryEdges).toBeLessThanOrEqual(2 * prior);
  expect(append.priorFieldJsonBytes).toBeLessThanOrEqual(256 * append.priorEntryIds);
  // Three edge queries, one summary batch and the engine checking the block before linking.
  expect(append.units).toBe(size);
  expect(append.writeOps).toBeLessThanOrEqual(2 * size);
  expect(append.readCalls).toBeLessThanOrEqual(5 * size);

  const [entryRowId] = entryRows;
  const done = { ...entries[0]!, status: 'ok' as const };
  const update = measure(entryRows, () => {
    const row = updateMessageToolEntry(blockId, { ...done, details: { output: 'file contents' } }, entryRowId);
    expect(row).toBe(entryRowId);
  });
  expect(displayed()).toMatchObject([done, ...entries.slice(1)]);
  expect(chatQueries.entryDetails(blockId)[done.id]).toEqual({ input: input(done.summary), output: 'file contents' });
  expect(update.priorEntryIds).toBeLessThanOrEqual(1);
  expect(update.entryEdges).toBe(0);
  expect(update.units).toBe(1);
  expect(update.writeOps).toBe(1);
  expect(update.readCalls).toBeLessThanOrEqual(2);
});

it('detaches both probes on failure and distinguishes an empty operation from missing data', () => {
  const prototype = Object.getPrototypeOf(query.ids([]));
  const before = Object.getOwnPropertyDescriptors(prototype);
  const { admin } = boundEars() as EarsEngine;
  const observe = admin.observe.bind(admin);
  const detached = vi.fn();
  using spy = vi.spyOn(admin, 'observe').mockImplementationOnce((observer) => {
    const off = observe(observer);
    return () => {
      off();
      detached();
    };
  });
  const none = new Set<IdOf>();
  expect(() =>
    measure(none, () => {
      throw new Error('interrupted');
    }),
  ).toThrow('interrupted');
  expect(detached).toHaveBeenCalledOnce();
  spy.mockImplementationOnce(() => () => {});
  expect(() => measure(none, () => query('ToolEntry').pickAll())).toThrow('bytes unavailable');
  expect(Object.getOwnPropertyDescriptors(prototype)).toEqual(before);
  expect(measure(none, () => {})).toEqual({
    readCalls: 0,
    readOps: 0,
    readResponseBytes: 0,
    units: 0,
    writeOps: 0,
    priorBatches: 0,
    priorEntryIds: 0,
    priorFieldJsonBytes: 0,
    entryEdges: 0,
  });
});
