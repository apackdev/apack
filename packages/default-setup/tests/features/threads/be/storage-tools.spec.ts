import { expect, it } from 'vitest'
import { boundEars, type CallReport } from '@apackdev/sdk/ears'
import { testCalls } from '@apackdev/sdk/testing'
import { chatService } from '#features/threads/be/services/chat.ts'
import { EARS, query } from '#generated/ears.ts'
import { repository } from '#generated/repository.ts'
import { recordStorageWork } from '../../../storage-work.ts'

// One read can request the entire block. Count the IDs in those batches and the edges actually
// returned alongside the engine's call counts. Exclude generated IDs from the picked fields' JSON.
function measure(entryRows: ReadonlySet<EARS.EntityId>, run: () => void) {
  const engine = boundEars()
  const { ids } = engine.query
  const calls = testCalls()
  const work = { priorBatches: 0, priorEntryIds: 0, priorFieldJsonBytes: 0, entryEdges: 0 }
  let totals: CallReport['totals']
  calls.start()
  try {
    engine.query.ids = (requested) => {
      const builder = ids(requested)
      const { outEdges, pick, pickAll } = builder
      builder.outEdges = (...args) => {
        const edges = outEdges(...args)
        for (const edge of edges) if (edge.kind === EARS.RelKind.HAS_ENTRY) work.entryEdges++
        return edges
      }
      const prior = typeof requested === 'string' ? 0 : requested.filter(id => entryRows.has(id)).length
      if (prior) {
        const record = <T extends { id: EARS.EntityId }[]>(rows: T) => {
          work.priorBatches++
          work.priorEntryIds += prior
          for (const { id, ...values } of rows) {
            if (entryRows.has(id)) work.priorFieldJsonBytes += Buffer.byteLength(JSON.stringify(values))
          }
          return rows
        }
        builder.pick = fields => record(pick(fields))
        builder.pickAll = () => record(pickAll())
      }
      return builder
    }
    run()
  } finally {
    engine.query.ids = ids
    totals = calls.stop().totals
  }
  return { ...work, readCalls: totals.read.calls, units: totals.unit.calls, writeOps: totals.unit.ops + totals.write.ops }
}

it.each([10, 50, 100])('appends %i distinct tools and patches one in place', (size) => {
  const threadId = repository.threadCommands.create({ topic: 'Tools', instructions: '' }).id as EARS.EntityId
  const { id: messageId } = repository.chatCommands.addMessage({ threadId, text: '', sender: 'assistant' })
  const blockId = repository.chatCommands.writeMessageBlock({
    messageId, block: { type: 'tool-activity', props: { state: 'streaming' } },
  })!
  const entries = Array.from({ length: size }, (_, i) => ({
    id: `tool-${i}`, tool: 'Read', summary: `file-${i}.ts`, status: 'running' as const,
  }))
  const entryRows = new Set<EARS.EntityId>()
  const input = (path: string) => ({ path, context: 'x'.repeat(1024) })
  const append = measure(entryRows, () => {
    for (const entry of entries) {
      const row = chatService.updateMessageToolEntry(blockId, { ...entry, details: { input: input(entry.summary) } })
      if (!row) throw new Error(`No row returned for ${entry.id}`)
      entryRows.add(row)
    }
  })
  expect(entryRows.size).toBe(size)
  const displayed = () => repository.chatQueries.blocksOf(messageId)[0]!.props.entries
  expect(displayed()).toMatchObject(entries)

  // Exercise both counters independently so a broken probe cannot report a free append.
  const control = measure(entryRows, () => {
    const edges = query.ids(blockId).outEdges(EARS.RelKind.HAS_ENTRY, EARS.Entity.ToolEntry)
    query.ids(edges.map(edge => edge.target)).pick(['entryId'])
  })
  expect(control).toMatchObject({ priorBatches: 1, priorEntryIds: size, entryEdges: size })
  expect(control.priorFieldJsonBytes).toBeGreaterThan(0)
  const full = measure(entryRows, () => { query.ids([...entryRows]).pickAll() })
  expect(full.priorEntryIds).toBe(size)
  expect(full.priorFieldJsonBytes).toBeGreaterThan(1024 * size)

  // At most one pass over prior rows and two over their edges per append. An indexed
  // lookup can remove both passes. Pulling full details into the batch exceeds the byte budget.
  const prior = size * (size - 1) / 2
  expect(append.priorEntryIds).toBeLessThanOrEqual(prior)
  expect(append.entryEdges).toBeLessThanOrEqual(2 * prior)
  expect(append.priorFieldJsonBytes).toBeLessThanOrEqual(256 * append.priorEntryIds)
  // Three edge queries, one summary batch and the engine checking the block before linking.
  expect(append.units).toBe(size)
  expect(append.writeOps).toBeLessThanOrEqual(2 * size)
  expect(append.readCalls).toBeLessThanOrEqual(5 * size)
  recordStorageWork(`tools.append-${size}`, append)

  const [entryRowId] = entryRows
  const done = { ...entries[0]!, status: 'ok' as const }
  const update = measure(entryRows, () => {
    const row = chatService.updateMessageToolEntry(blockId, { ...done, details: { output: 'file contents' } }, entryRowId)
    expect(row).toBe(entryRowId)
  })
  expect(displayed()).toMatchObject([done, ...entries.slice(1)])
  expect(repository.chatQueries.entryDetails(blockId)[done.id]).toEqual({ input: input(done.summary), output: 'file contents' })
  expect(update.priorEntryIds).toBe(0)
  expect(update.entryEdges).toBe(0)
  expect(update.units).toBe(1)
  expect(update.writeOps).toBe(1)
  expect(update.readCalls).toBeLessThanOrEqual(2)
  recordStorageWork(`tools.update-${size}`, update)
})
