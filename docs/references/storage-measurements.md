# Measuring storage work

Run the same application operations on both sides of a storage change. Start with clean checkouts
and the normal pinned install (`npm ci`). At the repository root, give each run a fresh output path.

```sh
npm run measure:storage -- --out /tmp/apack-before.json
npm run measure:storage -- --against /tmp/apack-before.json --out /tmp/apack-after.json
```

The command builds missing packages, generates the default pack’s entries and runs five backend
specs in sequence against local test databases. It needs no live profile. The output defaults to
`.apack/storage/`. Existing files are never overwritten. Keep both raw JSON files with the review.

## Reading a report

The [registry](../../scripts/lib/storage-work.ts) defines 62 workloads in fixture version 4.
A complete report contains 318 exact counters and 61 read response byte totals.
`--against` prints every changed count and differences in revision,
dirty status, Node, platform, architecture and installed releases. It shows both sets of raw bytes
for every measured read workload. For block-wide tool operations it also prints bytes per tool.
If that figure grows with the number of tools, one update can still do more than linear work.

- `work` contains deterministic counts. `readCalls` counts EARS read calls and `readOps` the operations
  they carried. `units` counts outer write units that EARS reports with at least one write,
  including aborted units. Nested scopes and read-only transactions add no units. `writeOps`
  includes unit and standalone writes.
  Counts are compared exactly. A change calls for review. The fixtures enforce their own correctness
  and work limits.
- `readResponseBytes` sums encoded read responses reported by the connection observer during each
  operation. Generated IDs vary in length. Compare the observations with ceilings and growth,
  allowing that variation. A complete run over budget saves the raw report, names each exceeded limit
  and exits unsuccessfully. A missing sample, failed fixture or incomplete comparison input fails
  without creating a report.
- The `ears-v1` instrument requires a positive response size for every read. It checks coverage
  against the call report. Zero bytes are valid for an operation that made no reads. History
  measures service calls only and has no byte value. V3’s draft observer returns zero for some
  reads. A future adapter must mark unavailable observations explicitly and use a separate instrument
  series. Reuse the semantic fixtures. Compare only equivalent observations.
- Runs may use different released revisions. Within a run, elmdb, EARS and the platform binding
  must share a release. The runner checks npm’s installed lock against the checkout lock, checks
  hoisting and checks for shadow installs along Node's lookup paths in the measured pack, SDK,
  harness and release trees. It resolves elmdb from EARS’ database entry and verifies the native
  binding that loads there. Use the released State package and unset `NAPI_RS_NATIVE_LIBRARY_PATH`.
  The preflight does not trace arbitrary worker imports or detect every manual edit in installed code.

Revise the fixture version when the caller, data, expected behavior or unit changes. Recollect the
baseline on both revisions using the same fixtures. Version 4 measures the transcript and aggregate
separately on threads with populated tool blocks. The runner rejects reports from earlier fixture
versions. The database instrument remains `ears-v1`.

## What each workload measures

| Workload | Operation and fixture | How to read it |
| --- | --- | --- |
| [direct](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | 40 threads, 300 regular messages in the main thread, 60 notes, then double all three. Both sizes add five markers and three queued messages. Read the page, list, searches, both transcripts, message, tab and startup. Also read one message with 0/5/40 tools. | Check both transcripts, individual messages and search hits against the writes, including timestamps. |
| [direct.blocks and direct.data-blocks](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read the transcript and aggregate independently for 10 and 40 messages. Each message has two tools with 4 KiB outputs. Tool IDs repeat across messages. | The transcript takes at most seven reads and the aggregate at most nine. Neither count may grow at 40 messages. Check exact summaries and the owning `props.blockId` on every message. Fetch full details separately on hover. |
| [direct.live-60 and direct.folded-60](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Read one message before and after compaction with 60 tools, each with a preview and a distinct 4 KiB output. | Measure `messageById` alone. Require the same summaries, fewer calls after compaction and no remaining child links. Verify full hover details separately in each phase. |
| [direct.queue](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Page 50 of 120 nonqueued messages plus 0/3/4/55 queued. | `messageRows` counts rows returned before slicing, including repeated windows. `selectedFields` counts requested field slots across those rows. Only status is projected. `overfetch` is rows minus `visibleIds`. Four queued items force a second window on this release. |
| [chat](../../packages/default-setup/tests/features/threads/be/storage-chat.spec.ts) | Open 50 messages plus three queued, add a second subscriber, expand the first to 100 and append text. Wait for both consumers and all watches. | `views` and `subscriptions` are live totals. Other counts are phase deltas. `pageRuns` and `messageRuns` count evaluations, `watchReads` counts reads in watches and `deliveries` counts updates to subscribers. |
| [tools](../../packages/default-setup/tests/features/threads/be/storage-tools.spec.ts) | Append 10/50/100 tools with a 1 KiB input field. Patch one by row ID. | `priorBatches` counts terminal answers containing earlier entries. `priorEntryIds` counts their actual rows, including a single-row lookup. `priorFieldJsonBytes` measures UTF-8 JSON of returned fields excluding row ID. `entryEdges` counts returned `HAS_ENTRY` edges. |
| [writer](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | Update an open block, pause for permission, repeat a tool, resume with a new result and finalize again at each tool count. | Compare open with resume. Verify order, retained input, latest output, detail visibility and row cleanup outside the meter. The resume ceiling reflects today’s quadratic reconstruction. Tighten it when that path changes. |
| [text](../../packages/default-setup/tests/features/threads/be/storage-writer.spec.ts) | Drive 33 flushes of the streaming writer on a controlled clock, then finalize. | Check appends 31/32/33, final searchable text, completion time and segment cleanup. `text.turn` includes all appends and finalization. Check the peak and total separately. |
| [history](../../packages/default-setup/tests/features/brain/be/storage-history.spec.ts) | Start and stop a Brain flow. Compare `starts` with `startsInsideAppUnit`. A second test checks rollback. | A calibrated `afterCommit` detects an active app unit at service entry. Test the eventual history database owner separately. |

Run `npm run measure:storage` to enforce a 24,000-byte ceiling on each 60-tool message read
and 1,600 bytes per message on each two-tool batch reader. The ordinary suite also rejects
a read as large as all 60 outputs or one full output per message in a batch. These checks
catch a reader that fetches large fields and discards them before returning the message.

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
chained, full-row, single-row and no-op probes. Neither selected JSON size nor encoded response
size measures physical I/O.

## Separate measurements

- These are instrumented backend counts. The two chat consumers share one view host. They do not
  launch windows, render Vue, cross IPC or measure time to first paint. Use the
  [application recording workflow](application-performance.md) without probes for latency and CPU.
- For v3, use elmdb's [native operation tests](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/tests/read_counts.rs).
  In that checkout run `cargo test --locked -p elmdb --features op-counts --test read_counts -- --test-threads=1 --nocapture`.
  The counters are process-wide. Isolate each measured operation. Record the upstream commit,
  feature flags, page size and fixture. A page copy counter cannot establish physical reads.
  That suite has its own schema and fixtures. It cannot establish apack's snapshot counts.
- The [cutover plan](../plans/elmdb-v3-cutover-and-read-efficiency.md) names the additional
  integrated tests required before making a storage or performance claim about the app.
