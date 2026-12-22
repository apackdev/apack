# elmdb v3 in apack

**Status — design and baseline.** [#738](https://github.com/spankyed/apack/pull/738) adds
[repeatable application measurements](../references/storage-measurements.md). It keeps
today's dependencies, profile format and production code. The next decisions are whether we can
preserve the independent execution log and whether recovery is safe across a whole profile.
Prove those before porting the repositories. The [execution order](#execution-order) owns S3 for apack.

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
actions, runtime and views. Include install, remove and reinstall. Regenerate API and facade reports
only through their update commands. No unchecked shape casts or silent drops at the boundary.

## Commit, projection and view correctness

1. **Keep reads, writes and durability distinct.** At the outer receipt, `seq ?? readSeq` identifies
   what the operation depends on. A fulfilled `admin.waitDurable` can say `lost`. Check its state
   before acknowledging success. A replacement fences the old handle and invalidates pending
   cursors and reads. A later numeric sequence cannot validate an earlier dataset. Stop admitting
   stale writes, surface the failure and re-open or adopt only after coordinated recovery. Never
   replay user effects as part of a transaction retry.
2. **One cursor owner per projection.** Replace the [checkpoint loop](../../packages/apack-sdk/src/runtime/projections.ts)
   with named cursors. Read the opaque token in the same unit that applies idempotent derived writes
   and advances it. Preserve the entire `changed.next` continuation, including within a commit.
   On conflicts re-read and recompute the bounded unit. Cap retries and expose a failed catch-up.
   Distinguish a hook's local delta from durable feed progress across hook rounds. Use `thisCommit`
   only if all earlier changes through that commit are accounted for.
3. **A gap requires an authoritative scan.** [Replacement drops feed history](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/replace.rs#L447-L455).
   A [feed page](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/crates/elmdb-hardwood/src/feed.rs#L270-L322) can be empty and done with
   `complete: false`. Replaying from zero can leave derived data empty. On a gap, reset or version
   mismatch, establish a start watermark before scanning, then enumerate source rows in stable key
   order, including relevant trash. Reconcile removed rows too. Persist the generation, last scanned
   key and start position with each chunk's writes. Keep the feed pinned there. Resume after a crash,
   replay the tail, and publish only the complete generation. Restart on a new gap or replacement.
4. **Prove the watermark.** A lazy unit can read snapshot S and acquire the writer at S+1 after
   an unrelated insert. Cursor compare-and-set protects the cursor, not an unread key range.
   Record the original lower bound or acquire the writer before establishing it. Use `readsFrom`
   only with a proof that the scan covers that boundary. Test an insert behind the scan key,
   updates and deletion ahead, pruning, competing workers, partial commits, self-writes,
   version change, crash after each chunk and repeated hook rounds. Compare against a fresh full
   rebuild. Require a checked result for migration and restore. Logging and resolving is insufficient.
5. **Views keep their own error and recovery state.** The [view host](../../packages/apack-host/src/views/index.ts)
   currently continues on either outcome of `caughtUp()`. In v3, preserve attribution to the view,
   read sequence and available causes. Deliver domain failures as typed results where appropriate.
   Keep engine failures separate so snapshot expiry can retry and terminal failures reject the barrier.
   Test two simultaneous views, failure and recovery of one, unsubscribe during read, equal-result
   suppression, local and external commits, disconnection, reopening and replacement with zero watches.

Run the [upstream consumer contracts](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/packages/ears/tests/apack-contract.spec.ts) and
repeat the critical paths through generated apack code. Keep the two State contracts separate.

- For apack's **pinned State**, port the [old test adapter](https://github.com/spankyed/apack-state/blob/67142686384d6bf6163aee5ecabe3394f742f1f1/checks/store-elmdb.mts)
  on a disposable branch. Replace its `begin()` bridge, add `scan` and `otherProcess` and parameterize
  the [memory-only conflict harness](https://github.com/spankyed/apack-state/blob/67142686384d6bf6163aee5ecabe3394f742f1f1/checks/write-conflict-check.mts)
  to run against memory and real v3. Include present keys, absent keys, range inserts and an unrelated write.
- For **redesigned State**, build its own Store adapter separately. Run
  [`checkStore`](https://github.com/spankyed/apack-state/blob/c4afc2314cd62442bdea2a26650cdde9eb1bb5a2/package/testing.ts#L381)
  and port the scenarios into `checks/package` for both kernels. Include replacement, loss and a held
  receipt. The old harness no longer exists there. Do not couple that runtime rollout to the elmdb pin.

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
  Keep the profile writer fence for profile operations. Engine locks only cover their own store.
- Persist an operation record and rollback material before the first replacement. Recover interrupted
  operations on startup before admitting callers. Preserve the old profile until migrations, required
  projections, application probes and durability all succeed. A failed or uncertain rollback must
  retain both copies and the failure reason. Inject termination after each replacement and during
  rollback, full disk, bad media, missing components, failed migrations and a second process.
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

- **Ownership and appends.** Give one thread command responsibility for owned message text, blocks,
  block text and tool entries. Use it for dismiss, undo and thread removal, with explicit trash,
  restore and destroy behavior. Check that siblings survive and no children are orphaned. For
  [tool writes](../../packages/default-setup/src/features/threads/be/repository/index.ts), use
  a unique lookup by block and external entry ID plus a transactional next position per block.
  A cached row ID is a hint. Validate ownership and handle retries, rollback and reload. Patch in
  place without allocating a position. Target zero scans of previous entries on append and bounded
  work per lookup. Verify distinct IDs, retries, updates, large details and concurrent writers.
- **Page membership.** Treat existing order as the oracle. A timestamp cannot represent queue
  relinking, ties or imported order. Choose one owner for parent, stable position and tie-breaker.
  Test queue and unqueue, markers, forks, edits, delete/restore, pagination during writes and import.
  Compare a generated sequence with today's order after each command. Preserve every queued ID and
  never repeat an older page. A stable cursor should fetch work proportional to the next page.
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
| 0 · apack tooling, this PR | Current-pin semantic fixtures, work reports and this plan | Repeat the same clean build twice, compare counts and check the normal suites. Record upstream native results separately. |
| 1 · host and CLI, current pins | Shared inventory, safer publication, then interruptible restore and recovery | Round trips and fault injection above. Start with history-only and wrong-kind media as failing tests. |
| 2 · default pack, current pins | Owned deletion and indexed tool writes in focused changes | Compare work reports, enforce the improved bounds and pass the ordering and lifecycle cases. |
| 3 · apack and elmdb, feasibility | Two-store Brain experiment, read and watch boundaries, parallel edges, membership, batch reads and cursor interleavings | Each has a passing real consumer or a minimal upstream reproducer. An unresolved requirement blocks the port. Measure the history owner against the current service before committing to it. |
| 4 · SDK, pack build and host | Integrated v3 schema, generated surface, transactions, views, projections and lifecycle | Stage 3 proved. Run pack and external fixture contracts and verify the offline converter on a disposable profile. Keep a separate State store review. |
| 5 · release and app | One switch to matching published artifacts after [elmdb #299](https://github.com/spankyed/elmdb/pull/299) or its successor lands on `main` | Pin the tested release SHA with `npm run deps:pin -- elmdb <sha>`. Check manifest, lock and native bindings on supported platforms. Re-run stages 1–4, fresh and converted profiles, restart, reset, backup, restore, CLI and packaged app on the exact pins. |
| 6 · default pack and performance | Page and rendering improvements, each optional index evaluated independently | Same answers, no lost updates, comparable before/after work reports, native counts and separate application recordings. Publish the write and storage tradeoffs alongside read gains. |

Run focused specs per change. Follow [repository validation](../../CLAUDE.md) for the integrated
head. The baseline uses `npm run chain -- --no-native`. Changes to compilation or generated build
boundaries require the full chain, relevant packaged checks and release evidence. Use
`npm run api:update` and `npm run facade:update -w @app/default-setup` when their surfaces change.
Do not use `deps:released` as a read-only check. Recheck the exact release against the
[upstream decisions](https://github.com/spankyed/elmdb/blob/9ea0d8874c0bb576ce441e9a516e458491112cb4/docs/v3/api-decisions.md) before pinning.
