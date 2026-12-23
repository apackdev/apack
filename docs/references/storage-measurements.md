# What storage work the specs hold

Five of default-setup's backend specs run the operations a user causes, on fixtures of several sizes, count what each
asked of the database, and fail when a count passes its limit or grows with the data. They run in the pack's unit suite
against local test databases, and need no live profile. The limits are in the specs, and nothing records the counts.

Run the same specs on both sides of a storage change, and read a changed limit as a change to review.

## The counts

- `readCalls` counts EARS read calls and `readOps` the operations they carried. `units` counts outer write units that
  EARS reports with at least one write, including aborted units. Nested scopes and read-only transactions add no units.
  `writeOps` includes unit and standalone writes.
- `readResponseBytes` sums the encoded read responses the connection observer reports during an operation. Generated IDs
  vary in length, so it is held to ceilings, never to an exact value. The observer has to report a size for every read
  the call report counted, or the measurement fails. Zero bytes are valid for an operation that made no reads.

Neither selected JSON size nor encoded response size measures physical I/O.

## What each spec measures

| Spec | Operation and fixture | How to read it |
| --- | --- | --- |
| [Direct reads](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | 40 threads, 300 regular messages in the main thread, 60 notes, then double all three. Both sizes add five markers and three queued messages. Read the page, list, searches, both transcripts, message, tab and startup. Also read one message with 0/5/40 tools. | Check both transcripts, individual messages and search hits against the writes, including timestamps. |
| [Reads of many tool blocks](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read the transcript and aggregate independently for 10 and 40 messages. Each message has two tools with 4 KiB outputs. Tool IDs repeat across messages. | The transcript takes at most seven reads and the aggregate at most nine. Neither count may grow at 40 messages. Check exact summaries and the owning `props.blockId` on every message. Fetch full details separately on hover. |
| [A message before and after compaction](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read one message before and after compaction with 60 tools, each with a preview and a distinct 4 KiB output. | Measure `messageById` alone. Require the same summaries, fewer calls after compaction and no remaining child links. Verify full hover details separately in each phase. |
| [The queue](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Page 50 of 120 nonqueued messages plus 0/3/4/55 queued. | `messageRows` counts rows returned before slicing, including repeated windows. Only status is projected. Four queued items force a second window on this release. |
| [The live chat](../../packages/default-setup/tests/features/threads/be/storage-chat.spec.ts) | Open 50 messages plus three queued, add a second subscriber, expand the first to 100 and append text. Wait for both consumers and all watches. | `views` and `subscriptions` are live totals. Other counts are phase deltas. `pageRuns` and `messageRuns` count evaluations, `watchReads` counts reads in watches and `deliveries` counts updates to subscribers. |
| [Tool entries](../../packages/default-setup/tests/features/threads/be/storage-tools.spec.ts) | Append 10/50/100 tools with a 1 KiB input field. Patch one by row ID. | `priorBatches` counts terminal answers containing earlier entries. `priorEntryIds` counts their actual rows, including a single-row lookup. `priorFieldJsonBytes` measures UTF-8 JSON of returned fields excluding row ID. `entryEdges` counts returned `HAS_ENTRY` edges. |
| [The tool writer](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | Update an open block, pause for permission, repeat a tool, resume with a new result and finalize again at each tool count. | Compare open with resume. Verify order, retained input, latest output, detail visibility and row cleanup outside the meter. The resume ceiling reflects today’s quadratic reconstruction. Tighten it when that path changes. |
| [The text writer](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | Drive 33 flushes of the streaming writer on a controlled clock, then finalize. | Check appends 31/32/33, final searchable text, completion time and segment cleanup. The turn's total includes all appends and finalization. Check the peak and total separately. |
| [History](../../packages/default-setup/tests/features/brain/be/storage-history.spec.ts) | Start and stop a Brain flow. A second test rolls back nested and outer application writes. | Every history node has to start inside an app unit, which an `afterCommit` probe tells at the service's entry. The execution log outlives the rollback. |

The specs reject a read as large as all 60 outputs, or as one full output per message in a batch. That
catches a reader that fetches large fields and discards them before returning the message.

A separate correctness test checks a populated thread header on the live chat page and the
aggregate. Changing only `chatState` from working to paused must update the subscription
while preserving the forced mode, pinned flag, instructions and context.

After seeding, the chat append, tool updates and stream writers run with production write-unit
enforcement. The fixture restores the previous setting even if a test fails. A cheaper operation
must still be legal.

The [test adapter](../../packages/default-setup/tests/storage-work.ts) observes `pick`, `pickAll`,
`pickOne` and `outEdges` at execution on the test engine, including derived builders. It restores
the getters and detaches the connection observer on failure. When a query changes terminals,
update the adapter and its controls together. Keep the production reader control alongside direct,
chained, full-row, single-row and no-op probes.

## What they don't measure

- These are backend counts. The two chat consumers share one view host. Nothing launches a window, renders Vue, crosses
  IPC or measures time, so no claim about latency or CPU follows from them.
- For v3, use elmdb's [native operation tests](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/tests/read_counts.rs).
  In that checkout run `cargo test --locked -p elmdb --features op-counts --test read_counts -- --test-threads=1 --nocapture`.
  The counters are process-wide. Isolate each measured operation. Record the upstream commit,
  feature flags, page size and fixture. A page copy counter cannot establish physical reads.
  That suite has its own schema and fixtures. It cannot establish apack's snapshot counts.
- The [cutover plan](../plans/elmdb-v3-cutover-and-read-efficiency.md) names the additional
  integrated tests required before making a storage or performance claim about the app.
