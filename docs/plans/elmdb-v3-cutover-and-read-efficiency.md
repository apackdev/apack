# elmdb v3 in apack

**Status — design and baseline.** [#738](https://github.com/spankyed/apack/pull/738) adds
[repeatable application measurements](../references/storage-measurements.md). It keeps
today's dependencies, profile format and production code. The next decisions are whether we can
preserve the independent execution log and whether recovery is safe across a whole profile.
Prove those before porting the repositories. The [execution order](#execution-order) owns S3 for apack.
The command that wrote work reports and the application recorder were deleted on 2026-12-23. The specs still
hold the counts, so compare those where a stage asks for a work report. Latency needs a new instrument.

## What the two trees establish

Compared [apack d92253d4](https://github.com/spankyed/apack/blob/d92253d40acf494a88240620cd8ec3c678761d0a/package.json) with
[elmdb #299 at 9ea0d887](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/api-decisions.md).
Recheck these contracts against the release commit. A green library test covers its fixture only.

| Assumption in the original plan | Decision and evidence |
| --- | --- |
| Upgrade an LMDB v2 install by switching dependencies and filenames | The [pinned reader](https://github.com/spankyed/elmdb/blob/9aafb09b2a9870d882c584ca99634d6fbf5b1b01/packages/ears/src/lmdb/database.ts#L12) reports `elmdb/1`. V3 requires a new directory, a different schema and a caller port. Keep one production reader. |
| Wait for a reader API and larger branch pages | The draft already has [synchronous reads](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/src/engine.ts#L192-L212), [tracked watches](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/src/engine.ts#L1497-L1569), read-only replay and covering indexes. [Hardwood format 8 defaults to 4 KiB](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/seam.md#L130-L151). The old #328 and Hardwood #263, #273, #274 and #275 list is superseded by tests on the actual pin. |
| One snapshot makes a thread open cheap | A snapshot bounds consistency. Work also depends on query shape, rows, watches and assembly. [Active chat](../../packages/default-setup/src/features/threads/fe/state/active-chat.ts) follows a page of IDs, then a view per visible message. The aggregate `threadData` serves a different operation. |
| The JS call report can enforce page, snapshot and primary-fetch budgets | The [v3 observer](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/src/query.ts#L1410-L1438) reports logical operations. Zero byte fields do not show that a read was free. Only an isolated [instrumented native build](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/op_counts.rs) can establish these engine counts. |
| A full message page costs one range scan and zero primary reads | [The upstream fixture](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/tests/read_counts.rs#L1433-L1499) distinguishes narrow previews from eager bodies across five types. Assert zero primary fetches only for a proven covered projection. Keep full text and large details out of that promise. |

Keep the [application fixtures](../references/storage-measurements.md) and their independent expected
answers across the switch. Calibrate each backend separately. Count returned rows and fields before
slicing, overfetch and visible results. Mark unsupported metrics unavailable. Compare only equivalent
units with positive and zero-work controls. Keep raw byte readings and growth bounds separate from
exact counts. A missing measurement cannot satisfy a budget.

For native budgets, add a test binding exposing `op-counts` to the actual apack queries. The draft
[Node binding](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-node/Cargo.toml#L14-L16)
doesn't expose them. Isolate each operation because counters are process-wide. Record snapshots,
actor hops, gets by tree, scans, rows and page copies separately. Keep this build out of release
measurements and use uninstrumented app recordings for latency.

## Transaction ownership

### Keep the execution log independent

The [app bus](../../packages/apack-host/src/bus/app.ts) runs a state step inside an app unit.
[Brain](../../packages/default-setup/src/features/brain/be/system.ts) starts and finishes nodes through
[its repository](../../packages/default-setup/src/features/brain/be/repository/index.ts).
The [SDK contract](../../packages/apack-sdk/src/services/run-history.ts) requires immediate independent
writes, including on a throwing app step. The baseline proves service entry during a real run and checks
nested rollback separately. [V3 rejects a second database write on the same thread](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/src/db/txn.rs#L63-L80)
even while the first unit is lazy. A second handle, a savepoint or a batch cannot solve this.
An after-commit queue would lose the evidence of failures. An app outbox has the same rollback problem.

**First integration experiment.** Give history an independent owner on a dedicated thread with its
own writable handle. Preserve the synchronous service contract. Bound the queue and individual
transport frames in both directions. Assemble large replies such as `tree` or unpaged `findRuns`
in chunks from one snapshot. Exercise a tree larger than the transport frame with a concurrent
writer and check every descendant. The owner must answer without calling back into the app, acquiring an app
lock or waiting for its event loop. Serialize starts, tree reads, finish and stop there. Keep ID
allocation, root resolution and parent lookup together. Return only after the history operation has
the same visibility it has today. Immediate visibility and durability are separate guarantees.

Supervise progress from an independent, responsive context. The synchronous caller cannot process
its own timer or worker-exit callbacks while blocked. Prove the supervisor can wake it on failure.
An owner death or lost response must unblock the caller with an attributed failure.
Never blindly replay an ambiguous append. Measure writer hold time, UI responsiveness, cold start,
steady-state node throughput and shutdown. An unbounded synchronous wait, a deadlock or material
regression stops the port. The alternative to test is moving the execution boundary outside the
app unit while preserving immediate ordering and state-step atomicity. A weaker history guarantee
requires a separate product decision.

Prove this on two **real v3 databases**, including a counterexample with same-thread writes. Exercise
parent and child in the same step, reads before return, failed savepoint and failed outer step,
late finish, unknown parent, postorder stop notifications, kill, worker death during a call,
startup cleanup and pruning, failed writes and closing
with requests in flight. Check the tree and app data after reopen. Read-only CLI access, backup and
restore must coordinate with this owner too.

### One app transaction boundary

The [action proxy](../../packages/apack-sdk/src/services/index.ts) infers a query from a repository
suffix and an asynchronous operation from a function constructor. The
[guard](../../packages/apack-sdk/src/ears/write-unit-guard.ts) changes engine methods.
Replace those conventions with generated declarations for queries, commands and orchestration.
Give each entry point only the operations it may use. Test a misleading name, an ordinary function
returning a promise, thenables and a command invoked through a nested repository.

| Caller | Boundary | Proof |
| --- | --- | --- |
| Standalone synchronous aggregate | The outer query enters `engine.read`. Nested queries share it, including on a read-only handle. | A second writer between two subqueries cannot tear the answer. One snapshot and zero writer hops for the standalone fixture, zero writes. |
| Tracked view | Use the engine's existing tracked read. Compose queries inside it. | Preserve read sequence and dependency ranges, including on empty results. No extra snapshot per helper. |
| App step or synchronous action command | The step owns the writer. Outside a step an authorized command opens one short unit. Reads join it and see its writes. | No attempted read-to-write escalation. Test nested rollback, hooks, counters, batches, embeddings, guards on both raw and generated paths and callback ordering. |
| Async work | Do I/O outside the unit. Pass the result to a synchronous command and revalidate prerequisites. | Reject asynchronous transaction bodies. Release external effects only at their promised commit or durability boundary. |

The host owns schema changes, backup, replacement, cross-process notifications and the clock.
On disposal stop admission, unregister listeners, cancel refresh work, settle or fail waiters,
drain the history owner and close each handle once before its clock. Test partial startup and reopen.
Port [open](../../packages/apack-host/src/database/open.ts) and refresh using explicit lifetime,
`admin.getSchema()`, `openReport.restored`, `onFoundElsewhere` and its disposer. Report recovery
and the affected store in UI, CLI and diagnostics. Retire assumptions about `isOpen`,
`closeAtExit` or a legacy acknowledgement API.

## Schema and pack contracts

Generate one pack-facing model from the [manifest](../../packages/apack-pack-format/src/declaration-schema.ts),
[declarations](../../packages/apack-sdk/src/framework/data-declaration.ts) and
[host schema](../../packages/apack-host/src/database/schema.ts). Port the [generator](../../packages/apack-pack-build/src/generate-entries.ts)
and its callers together. V3 returns `{ id, typeName, trashed, fields }` and has explicit create,
patch, link and batch operations. Keep engine administration out of pack code. A permanent facade
emulating the old fluent API would hide missing semantics. Fail generation on an unsupported
declaration with the pack, entity and field named.

| Contract at risk | Design to prove before accepting the generated API |
| --- | --- |
| IDs, short codes, defaults and timestamps | Preserve external IDs, creation order where observed, null versus absent, required fields, custom timestamps, uniqueness and allocator high-water marks. Create after import to catch reuse. Exercise archived types, disabled/re-enabled packs, collision diagnostics, schema re-declaration and deferred index builds. Queries must stay correct during builds. |
| Roles and note references | Preserve exact membership, including multiple targets. [Note links](../../packages/default-setup/src/features/notes/be/repository/link-utils.ts) include unresolved IDs and trashed notes. Use indexed membership records for inverse lookup where array equality cannot express membership. Specify trash, restore, rename and unlink order before attempting to patch or link trashed records. Run [convergence cases](../../packages/default-setup/tests/features/notes/be/references-converge.spec.ts). |
| Parallel edges | [Flow transitions](../../packages/apack-sdk/src/types/sdk-entities.ts) distinguish handle pairs on the same nodes. [Edge reports](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/src/protocol/reports.rs#L232) and [endpoint unlink](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-engine/src/commit/ops.rs#L513) do not supply the old edge-ID contract. Prefer an explicit transition record with stable identity, endpoints and handles. Round-trip two parallel edges through [edit](../../packages/apack-sdk/src/repositories/flow-repository.ts), remove one, export and import. Preserve parent acyclicity, weights and ordering. |
| Batch reconstruction | `getEdges` takes a single source. A deduplicated list of targets loses parent association, repeats, position and metadata. For owned rows use indexed parent and position fields as the authority. For shared relations prove a batch returning both endpoints, role, order and metadata or request that primitive upstream. Reject a per-parent query loop. Test two parents sharing one child and high fan-out. |

Build and run the default pack and an external fixture through compilation, generated declarations,
actions, runtime and views. Include install, remove and reinstall. No unchecked shape casts or silent
drops at the boundary.

## Commit, projection and view correctness

1. **Confirm durability before releasing output.** Use the outer receipt's `seq ?? readSeq`,
   including for reads of another writer's unsynced data. Require proof of durability for that
   dependency and the same [profile generation](#recovery-and-migration). A fulfilled
   `admin.waitDurable` can report `lost`. A rejected wait leaves durability unconfirmed. Never
   advance a watermark across epochs by sequence comparison alone. On replacement invalidate
   reads and cursors, surface failures and reopen or adopt only after coordinated recovery.
   Never replay user effects as part of a transaction retry.
2. **One cursor owner per projection.** Replace the [checkpoint loop](../../packages/apack-sdk/src/runtime/projections.ts)
   with named cursors. Read the opaque token in the same unit that applies idempotent derived writes
   and advances it. Preserve the entire `changed.next` continuation, including within a commit.
   On conflict reread and recompute the bounded unit. A hook's local delta cannot establish feed
   progress. Advance to `thisCommit` only after accounting for every change through the last hook
   round. Skip unchanged writes so replay of a projection's own output converges even after restart.
3. **A gap requires an authoritative scan.** [Replacement drops feed history](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/replace.rs#L447-L455).
   A [feed page](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/feed.rs#L270-L322) can be empty and done with
   `complete: false`. On a gap, reset or version mismatch, build a separate generation from source
   rows in stable key order, including relevant trash. Reconcile removals. Pin the cursor at the
   original snapshot before scanning. A lazy unit can upgrade from S to S+1 after an insert outside
   its tracked ranges. Use `readsFrom` only if the scan covers that boundary. Persist generation,
   version, last scanned key and start position with each chunk. Resume only on the same dataset
   and version. Discard an incomplete generation on a new gap or replacement.
4. **Bound catch-up.** Replay from the start position, checking `complete` on every page.
   [A cursor can survive a gap](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/tests/feed_maintenance.rs#L161-L213).
   Cap conflict retries, replay work and restarts across the operation, including crash recovery.
   On exhaustion, fence source writers across processes and scan afresh without depending on feed
   retention, or fail explicitly with the previous generation intact. For either rebuild, fence
   writers through final reconciliation and atomically publish the generation and cursor at the
   proven boundary. Require checked success for migrations and restore.

   Force retention loss with `unsafeTestFeedCapSegments: 1` and rebuild writes alone, then with concurrent
   source writes. Include changes to the projection's own input types, repeated hook rounds, inserts
   behind the scan key, edits and deletes ahead, competing workers, partial commits, version changes
   and crashes after each chunk. Compare with a fresh full rebuild at handoff. Race a write on each
   side of publication and prove the first incremental pass misses nothing.
5. **Views keep their own error and recovery state.** The [view host](../../packages/apack-host/src/views/index.ts)
   currently continues on either outcome of `caughtUp()`. In v3, preserve attribution to the view,
   read sequence and available causes. Deliver domain failures as typed results where appropriate.
   Keep engine failures separate so snapshot expiry can retry and terminal failures reject the barrier.
   Test two simultaneous views, failure and recovery of one, unsubscribe during read, equal-result
   suppression, local and external commits, disconnection, reopening and replacement with zero watches.

### State store conformance

Run the [upstream consumer contracts](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/tests/apack-contract.spec.ts) and
repeat the critical paths through generated apack code. Keep the two State contracts separate.

- For apack's **pinned State**, port the [old test adapter](https://github.com/spankyed/apack-state/blob/67142686384d6bf6163aee5ecabe3394f742f1f1/checks/store-elmdb.mts)
  on a disposable branch. Replace its `begin()` bridge, add `scan` and `otherProcess` and parameterize
  the [memory-only conflict harness](https://github.com/spankyed/apack-state/blob/67142686384d6bf6163aee5ecabe3394f742f1f1/checks/write-conflict-check.mts)
  to run against memory and real v3. Include present keys, absent keys, range inserts and an unrelated write.
- For **redesigned State**, supply the watermark adapter to [`checkStore`](https://github.com/spankyed/apack-state/blob/c4afc2314cd62442bdea2a26650cdde9eb1bb5a2/package/testing.ts#L306-L381)
  with `crash`, `crashBetweenHandlers`, `loseTail`, `sync` and `drain`. Hold a receipt short of durability
  and drain pending notifications without flushing that tail. Require all seven results by name with
  status `passed` for this harness. Cover commit monotonicity, handler rollback, durability monotonicity,
  publication order, both crash windows and tail loss. Reject missing and skipped cases.
  The helper uses the [package runtime](https://github.com/spankyed/apack-state/blob/c4afc2314cd62442bdea2a26650cdde9eb1bb5a2/package/index.ts)
  backed by core. Keep the runtime rollout separate from the elmdb pin.

**Guard the next dependent write.** Redesigned State can start another step before a loss
notification arrives. Track the unsynced dependencies of its in-memory state, including reads.
Test [`transactWithReceipt(fn, { holds: seq })`](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb/src/db/txn.rs#L307-L319)
on the outer writable step. A nonzero sequence acquires the writer before the callback and
checks that history still contains that commit. Durability and profile checks still apply.
Use one sequence only if it covers the full dependency chain. Otherwise confirm outstanding
dependencies before proceeding. [Nested and read-only units reject the option](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-node/src/options.rs#L66-L69).
Measure writer wait and hold time against lazy acquisition, including steps that write nothing.

Supplement the simulated cases in `checks/package` with **two processes** sharing a real v3
store. Run against both core and reference. Race external writes, replacement and recovery
with the next step. After [loss of an unsynced commit](https://github.com/spankyed/apack-state/blob/c4afc2314cd62442bdea2a26650cdde9eb1bb5a2/package/testing.ts#L1317-L1340),
attempt a dependent write and queue more inputs before State receives the notification.
Require `DURABILITY_LOST` before the callback and return `lost` from that step with the proven
durable prefix. If retention is uncertain, stop with `unknown` and leave pending answers
unconfirmed. In both cases require closure, no dependent or queued writes, and no successful
reply or peer output from discarded steps. Verify the surviving rows again after reopen.
Repeat with a retained commit across an epoch change and prove the guarded write succeeds.

## Recovery and migration

The current [host](../../packages/apack-host/src/backup/index.ts) can produce a history-only backup
that restore refuses. A file in place of the media directory can pass an existence check. The
[CLI verifier](../../packages/apack-cli/src/commands/db/backup-verify.ts) and the host use different
rules. Close this gap on today's dependencies.

- The app store is mandatory for a profile backup. History and media are explicit optional components.
  Give a separate log export its own name if needed. Share a typed inventory and one host inspector
  between export, preview, CLI verification and restore. Use logical store names. Treat absence,
  unreadability and wrong kinds differently. Check metadata, role and schema by opening declared
  stores read-only. Reject a file where a directory is required. Count regular-file bytes, including
  journals, for preview and server diagnostics. Present missing-pack decisions separately.
- Copy into a fresh sibling, finish the files, write the actual inventory, re-open and validate it,
  then publish exclusively. Restore the exact inspected copy. State the consistency boundary of a
  live backup. Require quiescence across app, history and media to promise a common point in time.
- **Make a busy refusal actionable.** The [default Brain](../../packages/default-setup/src/content/flows/root-flow.ts)
  normally stays active through `keepAlive()`. Under a cross-process profile fence, block new
  runs and check live ownership. Refuse before mutation if busy or ownership is uncertain.
  Release the fence and leave work running. Show the active runs and offer a separate
  [Kill Brain](../../packages/default-setup/src/features/brain/fe/settings.vue) action. Wait for
  the Brain to stop and pending calls to drain. Require an explicit retry that checks again
  under the fence. Test refusal, successful retry and a restart racing that retry. Separately
  crash the owner and prove stale `active` rows alone cannot block restore once exclusive
  ownership is established.
- **Replace only the recorded components.** [Host acceptance](../../packages/apack-host/src/services/app-data.ts)
  currently calls `stopActive()` unconditionally. Limit it to imported history.
  [`apack db import --force`](../../packages/apack-cli/src/commands/db/destructive.ts) must
  still refuse a running app. Skip opening omitted history because a [writable open](../../packages/apack-host/src/database/open.ts)
  can create it or move it aside. For both entry points test all combinations of history and
  media, success and failure immediately after history handling. Verify app rows, run trees
  and files after reopen. Omitted components must remain unchanged or absent through
  acceptance, rollback and startup recovery.
- **Fence requests across profile changes.** The [replacing handle adopts its new epoch](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/store.rs#L802-L809).
  Stamp work at admission with a shared profile generation kept outside the replaced data. Before
  reset, replacement and each rollback, close admission, drain or fail outstanding work and advance
  the generation even when restoring the original data. Check it under the fence before writing or
  delivering results. Delay queued commands, async completions, history frames and replies across
  each boundary on the same handle and a second stale handle. Require no stale mutation or
  delivery, including after adoption.
- Persist an operation record and rollback material before the first replacement. Keep both
  through host acceptance, including migrations, required projections, application probes and
  durability. If CLI import defers acceptance to the next launch, report it as pending and
  require all writers to honor that record. Recover or roll back pending operations before
  normal writable opens, [startup `stopActive()` and pruning](../../packages/apack-host/src/services/run-history.ts)
  or admission. Check omitted components before testing ordinary startup cleanup separately.
  A failed or uncertain rollback must retain both copies and the failure reason. Inject
  termination after each replacement and during rollback, full disk, bad media, missing
  components, failed migrations and a second process.
- Use the v3 [administration API](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/src/engine.ts#L105-L144) for
  `backupAsync`, `replaceWith` and health checks. Close through the handle owner. Centralize directory handling in the
  [layout owner](../../packages/apack-host/src/database/layout.ts). Remove `data.mdb` and `lock.mdb`
  assumptions from server stats, CLI targeting, reset, tests and fixtures. Test a truly read-only
  mount after an unclean exit, checking journal replay with no filesystem changes. Permission bits
  alone do not exercise a read-only filesystem.

For a retained developer profile, follow [offline conversion](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/api-decisions.md#moving-data-to-v3).
Stop writers. Preserve the original, a backup and its matching reader. Export logical data with the
old reader, including both stores, undeclared or disabled pack data, trash, relations, embeddings,
settings, counters and allocator state. Inventory media. Import into a new directory through the
v3 APIs. A v3 dump has its own format. Check indexes and compare IDs, counts, content, ordered
transcripts, queue order, notes, transitions and run trees. Prove restore of a fresh backup. Switch
all readers and writers together. Before admitting writes, rollback means reopening the preserved
copy. After new writes, reconcile them first. No dual reader or in-place conversion ships.

## Which work should shrink

- **Ownership.** Give one thread command responsibility for owned message text, blocks,
  block text and tool entries. Use it for dismiss, undo and thread removal, with explicit trash,
  restore and destroy behavior. Check that siblings survive and no children are orphaned.
- **Tool writes.** Index each block and external tool ID pair uniquely. Allocate a position from
  the block's sequence in the insert transaction. In the [writer](../../packages/default-setup/src/content/actions/claude-code/_helpers/tool-activity-writer.ts)
  map each ID to its slot and row. Validate cached ownership after retries, rollback and reload.
  Patch in place. Require bounded lookups and zero scans of earlier entries on append, duplicate
  delivery and patch. Make a [permission pause](../../packages/default-setup/src/content/actions/claude-code/_helpers/stream-consumer.ts)
  distinct from completion. Stop showing activity but retain rows and the map through resume. Fold
  once at completion. If a terminal block must reopen, reconstruct it once in one bulk transaction.
  Check concurrent writers, order, denied and error states, retained input and latest output on
  hover, large details absent from message reads and idempotent finalization.
- **Text folding.** Reuse the segments already read by [the append command](../../packages/default-setup/src/features/threads/be/repository/index.ts)
  and measure bulk cleanup before changing the threshold. Keep the single-append watch case.
  Measure appends 31, 32 and 33, finalization and the whole turn. Budget the worst update separately
  from total work. Check exact text, searchability after folding and no leftover segments or links.
- **Page membership.** Model the full relation from command inputs. Queueing moves a message to
  the end. Cancellation preserves its position. Preserve relation order, including timestamp ties
  and imported order, within each group. Return the last `limit` nonqueued messages followed by
  **all** queued messages. Set `hasMore` exactly when the nonqueued count exceeds `limit`.
  At limits 1 and 50, queue `limit + 5` messages then cancel all but the first. Today's suffix
  scan misses that queued ID.
  Require transcript and page to agree with the model after every generated command,
  including requeue, unqueue, relinking, markers, forks, edits, delete/restore and import.
  Index queued membership separately with one owner for parent, position and tie-breaker. Keep
  work proportional to the page plus queue at fixed limits as history grows. Test 0, 3, 4 and
  more than a page queued. Use a stable cursor and check for repeats during concurrent pagination.
- **Hydration and rendering.** Keep ordered IDs and keyed content. Avoid walking the whole ID list
  on each arrival. Try batched first fill only with a race test between initial read and live follow.
  Retain shared subscriptions and local updates on streaming. Measure cold and warm open, second
  window, hover, load more, stream and close on 100, 1,000 and 10,000 messages with skewed blocks
  and large details. Record runs, changed deliveries, rows, serialization, renderer work and
  uninstrumented latency separately. Check subscriptions return to baseline. Defer incremental
  top-K until large measured watch reruns justify it.
- **Indexes follow callers.** Keep headers, full transcripts, fork reads and preview fields
  distinct. Benchmark membership only, then narrow covering fields, then eager hydration. Validate
  key/include overlap, optional fields and the [900-byte limit](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/clustering-and-covering.md).
  Exercise long text and overflow. Keep `storeExtId` on eligible value/order indexes by default.
  Audit content keys, labels/categories, names, pinned, queued, block type, note title and membership,
  folder and document keys with actual ID callers. Keep text, trigram and vector postings compact.
  Test filtered IDs, live and trashed counts and deep pagination with native counters. Compare
  insert, patch, reordering, delete, rebuild, database size and retained memory before adding an
  index. Revisit title filtering, repeated catalog reads and history pagination with equivalent
  measurements. Reject an optimization that moves unbounded work to writes or changes an answer.

## Execution order

Each row describes an independently reviewable result. Stages 1–3 can proceed in parallel
after the baseline. Keep v3 experiments on an isolated integration branch until all required
contracts are available. Do not land local dependency overrides or a partially converted runtime.

| Stage and owner | Deliverable | Exit condition |
| --- | --- | --- |
| 0 · apack tooling, this PR | Current-pin semantic fixtures, work reports and this plan | A harmless chain preserves counts. Reject full tool rows, eager batch or folded details, per-message aggregate lookups, wrong block ownership, missing or stale chat headers, writes outside transactions, wrong or missing timestamps, a fourfold page limit and reversed transcripts. Compare two clean runs and check the normal suites. Record upstream native results separately. |
| 1 · host and CLI, current pins | Shared inventory, safer publication, then interruptible restore and recovery | Start with history-only backups and wrong-kind media as failing tests. Prove round trips, omitted component isolation, rejection of stale work and fault recovery. |
| 2 · default pack, current pins | Owned deletion, queue correctness, indexed tool writes, pause and resume, text folding in focused changes | Reproduce the cancellation failure first. Pass generated ordering and lifecycle cases. Compare work reports and enforce the improved bounds. |
| 3 · apack and elmdb, feasibility | Two-store Brain experiment, read and watch boundaries, parallel edges, membership, batch reads and bounded rebuilds | Prove each with a real consumer. Unresolved cases block the port and need minimal upstream reproducers. Measure the history owner against the current service before committing to it. |
| 4 · SDK, pack build and host | Integrated v3 schema, generated surface, transactions, views, projections and lifecycle | Prove stages 1–3. Run pack, external fixture and pinned State contracts and verify the offline converter on a disposable profile. Review redesigned State separately. |
| 5 · release and app | One switch to matching published artifacts after [elmdb #299](https://github.com/spankyed/elmdb/pull/299) or its successor lands on `main` | Pin the tested release SHA with `npm run deps:pin -- elmdb <sha>`. Check manifest, lock and native bindings on supported platforms. Re-run stages 1–4, fresh and converted profiles, restart, reset, backup, restore, CLI and packaged app on the exact pins. |
| 6 · default pack and performance | Page and rendering improvements, each optional index evaluated independently | Same answers, no lost updates, comparable before/after work reports, native counts and separate application recordings. Publish the write and storage tradeoffs alongside read gains. |

Run focused specs per change. Follow [repository validation](../../CLAUDE.md) for the integrated
head. The baseline uses `npm run chain -- --no-native`. Changes to compilation or generated build
boundaries require the full chain, relevant packaged checks and release evidence.
Do not use `deps:released` as a read-only check. Recheck the exact release against the
[upstream decisions](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/api-decisions.md) before pinning.
