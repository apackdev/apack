# What storage work the specs hold

Four specs of the threads run the operations a user causes, on fixtures of several sizes, count what each asked of the
database, and fail when a count passes its limit or grows with the data. One of the pages ([their
views](../../packages/default-setup/tests/features/pages/views.spec.ts)) holds that the tree and the search make as many
read calls for 60 pages as for 10. They run in the pack's unit suite against local test databases, and need no live
profile. The limits are in the specs, and nothing records the counts.

Run the same specs on both sides of a storage change, and read a changed limit as a change to review.

## The counts

- `readCalls` counts the reads: one for each query that is run, whatever it asks for, and one for a `get` or a `getField`.
  `units` counts the outer write units that wrote something, those that were undone too. Nested ones and those that only
  read add none. `writeOps` counts the writes, in a unit or by themselves.
- `answerBytes` is the size of what the reads answered, as JSON in UTF-8. Generated ids vary in length, so it is held to
  ceilings, never to an exact value.
- `rowsScanned` is the engine's own answer to how many rows a query goes through (`explain()`), asked once nothing is
  counted any more. A page of a chat is held to it: it may go through no more rows than it answers.

None of them is a reading from the disk.

## What each spec measures

| Spec | Operation and fixture | How to read it |
| --- | --- | --- |
| [Direct reads](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | 40 threads, 300 regular messages in the main thread, then double both. Both sizes add five markers and three queued messages. Read the page, list, searches, transcript, message, artifacts and startup. Also read one message with 0/5/40 tools. | Check the transcript, individual messages and search hits against the writes, including timestamps. |
| [Reads of many tool blocks](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read the transcript for 10 and 40 messages. Each message has two tools with 4 KiB outputs. Tool IDs repeat across messages. | It takes at most seven reads, and no more at 40 messages. Check exact summaries and the owning `props.blockId` on every message. Fetch full details separately on hover. |
| [A message before and after compaction](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read one message before and after compaction with 60 tools, each with a preview and a distinct 4 KiB output. | Measure `messageById` alone. Require the same summaries, fewer calls after compaction and no remaining child links. Verify full hover details separately in each phase. |
| [The queue](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Page 50 of 120 nonqueued messages plus 0/3/4/55 queued. | Three reads whatever waits: the thread, its last messages, and those that wait. `messageRows` counts the rows answered before the page is cut from them, by their ids alone. |
| [The live chat](../../packages/default-setup/tests/features/threads/be/storage-chat.spec.ts) | Open 50 messages plus three queued, add a second subscriber, expand the first to 100 and append text. Wait for both consumers and all watches. | `views` and `subscriptions` are live totals. Other counts are phase deltas. `pageRuns` and `messageRuns` count evaluations, `watchReads` counts reads in watches and `deliveries` counts updates to subscribers. |
| [Tool entries](../../packages/default-setup/tests/features/threads/be/storage-tools.spec.ts) | Append 10/50/100 tools with a 1 KiB input field. Patch one by row ID. | `priorBatches` counts the answers that hold earlier entries, `priorEntryIds` the entries in them, a single one that is looked up too. `priorFieldJsonBytes` measures UTF-8 JSON of returned fields excluding row ID. `entryEdges` counts returned `has_entry` edges. |
| [The tool writer](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | With 10/50/100 tools at work: a result, a pause for a question, a late result, and the end. | The first three cost the same at every size, and the end its share for each tool. Order, retained input, latest output, detail visibility and row cleanup are verified outside the meter. |
| [The text writer](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | Drive 33 pieces of a reply on a controlled clock, then end it. | Check appends 31/32/33, final searchable text, completion time and segment cleanup. The turn's total includes all appends and finalization. Check the peak and total separately. |

The specs reject a read as large as all 60 outputs, or as one full output per message in a batch. That
catches a reader that fetches large fields and discards them before returning the message.

A separate correctness test checks a populated thread header on the live chat page. A turn that ends must update the
subscription, and leave what the thread is set to as it was.

After seeding, the chat append, tool updates and stream writers run with production write-unit
enforcement. The fixture restores the previous setting even if a test fails. A cheaper operation
must still be legal.

The [test adapter](../../packages/default-setup/tests/storage-work.ts) stands in for the bound `query`, `get` and `getField`
while it measures, hears each read as it is run, and puts them back when the measured code throws too. What it heard is
held against the call report, which counts for itself: a read that went past it fails the measurement. When a query gets
another way to be run, add it to the adapter's list and to the controls in the spec of the tool entries.

## What they don't measure

- These are backend counts. The two chat consumers share one view host. Nothing launches a window, renders Vue, crosses
  IPC or measures time, so no claim about latency or CPU follows from them.
- How much the database looked at is for elmdb's [native operation
  tests](https://github.com/apackdev/elmdb/blob/main/crates/elmdb/tests/read_counts.rs). In that checkout run
  `cargo test --locked -p elmdb --features op-counts --test read_counts -- --test-threads=1 --nocapture`.
  The counters are process-wide. Isolate each measured operation. Record the upstream commit,
  feature flags, page size and fixture. A page copy counter cannot establish physical reads.
  That suite has its own schema and fixtures. It cannot establish apack's snapshot counts.
- [What the data still needs](../plans/storage-next.md) says which reads should cost less, and what would show it.
