# Measuring storage work

Run the same application operations on both sides of a storage change. Start with clean checkouts
and the normal pinned install (`npm ci`). At the repository root, give each run a fresh output path.

```sh
npm run measure:storage -- --out /tmp/apack-before.json
npm run measure:storage -- --against /tmp/apack-before.json --out /tmp/apack-after.json
```

The command builds missing packages, generates the default pack's entries and runs the four backend
specs in sequence. The fixtures use the test harness with real repositories and local databases.
No live profile is needed. Without `--out` the report goes under `.apack/storage/`. The command
refuses to overwrite a file. Keep reports with the review evidence.

`--against` prints every changed count, including improvements. A difference alone has no pass or
fail meaning. The specs enforce result semantics, call ceilings and sharing. A failed spec,
missing or duplicate workload, changed metric set, invalid count or incompatible workload version
prevents a new report. The tests also run in the normal suite. Only this command writes a report.

## What the report measures

The [runner](../../scripts/measure-storage.ts) records time in UTC, Git revision and dirty state,
Node version, platform, architecture and dependency URLs from npm's installed lock including the
elmdb platform package. A local link or native binding override cannot establish a release baseline.
Use clean installs, match the environment and review the reported pins. The URLs describe installation
provenance and cannot detect manual changes to files inside `node_modules`.

| Workload | Operation and fixture | How to read it |
| --- | --- | --- |
| [direct](../../packages/default-setup/tests/features/threads/be/query-work.spec.ts) | Page, list, search, notes, transcript, thread data, one message, tab and chat start at two scales. Scale 1 has 40 threads, 300 regular messages in the main thread and 60 notes. Scale 2 doubles those counts. Both add five markers and three queued messages. Also read one message with 0/5/40 tool entries and transcripts of 10/40 messages with two tools each. | Compare calls and operations as size grows. The answers must retain order, content and membership. A fixed number of calls can still process the whole data set. |
| [chat](../../packages/default-setup/tests/features/threads/be/storage-chat.spec.ts) | Follow a page of 50 plus three queued items and their individual message views. Subscribe a second consumer to the same keys. Expand the first to 100 plus the queue. Append text to one visible reply. | `views` and `subscriptions` are live totals at the end of each phase. Every other count is a phase delta. `pageRuns` and `messageRuns` count evaluations, `watchReads` counts reads in watches and `deliveries` counts updates to subscribers. For the append, wait for both updates and all watches to catch up. |
| [tools](../../packages/default-setup/tests/features/threads/be/storage-tools.spec.ts) | Append 10/50/100 distinct entries to one block with a 1 KiB input field each. Separately patch one by stored row ID. Verify order, input preservation and new output. | `priorBatches` and `priorEntryIds` count earlier entries requested in batched `query.ids` picks. `priorFieldJsonBytes` counts UTF-8 JSON of their returned fields excluding row ID. `entryEdges` counts returned `HAS_ENTRY` edges. Controls exercise narrow and full picks. |
| [history](../../packages/default-setup/tests/features/brain/be/storage-history.spec.ts) | Start and stop a Brain flow, checking the run tree. Compare total starts with starts during an app transaction. A separate rollback test checks savepoint and outer aborts. | A calibrated `afterCommit` callback detects an active app unit at the service boundary. This says where the caller runs. Test the eventual history database owner separately. |

`readCalls` and `readOps` come from the EARS call report. `units` counts reported transaction
calls. `writeOps` includes operations in units and standalone writes. Tool probes observe the current
builders, including `pick`, `pickAll` and `outEdges`. When changing the access path, follow it with
the probes and recheck both controls. A path that bypasses a probe can produce a misleading zero.
The JSON byte measure describes a selected JS payload. It says nothing about native transfer or disk I/O.

Fixture version 1 has 34 workloads. Keep the [schema](../../scripts/lib/storage-work.ts) and
the controls together. Bump the version when the operation, fixture, counter semantics or shape
changes. To compare new instrumentation, run it on both revisions before drawing conclusions.
Keep semantic fixtures across the engine switch even if some engine-specific counters need a new series.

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
