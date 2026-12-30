# Documentation

The [README](../README.md) says what apack is and how to run it, and [how packs are written](authoring-packs.md) how to
add to it. [CLAUDE.md](../CLAUDE.md) has the rules for changing this repository, and what to run after a change.

## Where to look

| Directory | Purpose | What belongs here |
|---|---|---|
| [references/](references/) | How the current system works | Architecture, internal contracts, operational guidance and reusable lessons |
| [references/guides/](references/guides/) | Development environment guides | Agent access, practical workflows, resource ownership and operational safeguards |
| [references/adr/](references/adr/) | Decisions that shape the code | What was decided and why, what it gives up, and when to look at it again. One that was reversed stays, and names what took its place |
| [goals/](goals/) | Delivery scope and completion | Required outcomes, execution order, remaining checkpoints and acceptance |
| [plans/](plans/) | Intended designs | Proposed contracts, decisions, dependencies and acceptance cases |
| [plans/deferred/](plans/deferred/), [deferred/](deferred/) | Designs that wait | What nobody works on yet. Each says what would have it taken up |
| [references/evidence/](references/evidence/) | What happened | Evidence for active investigations; archive completed or superseded records with their attached data |
| [issues/](issues/) | Problems awaiting resolution | Reproductions, observed impact and unresolved findings |
| [archive/](archive/) | Historical work and decisions | Completed, superseded, absorbed, abandoned or rejected documents with explicit status |

Goals coordinate delivery; subsystem plans own detailed designs. Small goals may contain their design
without a separate plan. Reference describes implemented behavior; evidence records what a particular
investigation or checkpoint established, including its limits. Moving a document never changes whether
its requirements are complete.

## Current work

How a pack says what it is made of, how it is built, and what becomes of what it ships are three decisions:
[packs written in TypeScript](references/adr/packs-written-in-typescript.md), [the plain build](references/adr/plain-pack-build.md)
and [what a pack ships](references/adr/what-a-pack-ships.md). How a window and the backend talk is
[a fourth](references/adr/one-message-path.md), and [what a site that lists packs reads](references/adr/packs-are-listed-by-their-releases.md)
a fifth.

How the app drives Claude Code and Codex is [a decision that is proposed](references/adr/agents-by-their-own-protocol.md), and
[a goal](goals/goal-agents-at-parity.md) lists what a person can do with them elsewhere and not yet here.

Goals and plans carry their own status, and this index is not a second backlog. Consult a document's status rather than
treating historical handoffs as additional instructions.

For interactive Windows development, use the
[Windows development VM guide](references/guides/windows-development-vm.md). It covers access, source
transfer, focused validation, costs, shutdown and recovery.

For this host's shared external OrbStack data location, safe relocation and verification, see the
[Docker storage guide](references/guides/docker-storage.md).

For the work each backend operation may ask of the database, which specs count and hold, see
[storage measurements](references/storage-measurements.md). What is left to do about the data is in
[a plan of its own](plans/storage-next.md).

A terminal's process is owned by a Rust broker outside the app, installed as a package from its own repository: see
[the terminal broker](references/broker.md).

## What the archive holds

Finished, superseded and rejected work. Of what was archived before 2026-12-23, only the documents that a guide, a comment in
the code, an open plan or a document of elmdb's points to are here. The rest is deleted, and stays readable in git:
`git show --stat 023474f474` lists it, and `git show 023474f474^:docs/archive/goals/<name>.md` prints one.

- **Packs, their contracts and settings**, all from when a pack was described by a manifest in JSON:
  [complete settings and discoverable pack contracts](archive/goals/goal-settings-and-pack-contracts.md),
  [its evidence](archive/references/evidence/settings-and-pack-contracts.md),
  [one kind of pack](archive/goals/goal-one-kind-of-pack.md),
  [package boundaries](archive/goals/goal-package-boundaries.md),
  [the manifest redesign](archive/goals/goal-manifest-redesign.md),
  [dependable manifests](archive/plans/manifest-maturity.md),
  [what a manifest declared, and what the app read of it](archive/references/declarative-contributions.md),
  [discovery without activation](archive/plans/discovery-without-activation.md),
  [declared capabilities](archive/plans/declared-capabilities.md),
  [the settings extraction](archive/plans/settings-architecture.md),
  [the content compiler](archive/goals/goal-generic-content-compiler.md),
  [content the user may come to own](archive/plans/pack-content-apply.md),
  [apply order and retry](archive/goals/goal-pack-apply-order-and-retry.md),
  [faults that cost one feature](archive/plans/pack-fault-isolation.md),
  [isolated pack frontends](archive/goals/goal-pack-frontend-isolation.md),
  [unsaved state across a reconnect](archive/plans/reconnect-without-remount.md),
  [sender-enforced audiences](archive/goals/goal-sender-enforced-audiences.md),
  [decisions not to act](archive/plans/decisions.md),
  [moving the calendar into a pack of its own](archive/issues/postmortem-external-pack-calendar-extraction.md),
  [what the app said of a pack that others needed](archive/references/evidence/starter-dependency-diagnostics.md),
  [what a pack's release needs](archive/plans/external-pack-release-readiness.md),
  [the compiler's input snapshot](archive/references/evidence/build-input-snapshot-proof.md).
- **Flows and the chat's agents:** [how the flow canvas placed its nodes](archive/references/track-layout.md),
  [a created row and its type's defaults](archive/plans/create-step-defaults.md),
  [a session of Claude Code's that was gone](archive/issues/revert-session-expired.md).
- **State machines, and how the app's processes talk:** [from XState to `@apackdev/state`](archive/plans/apack-state.md),
  [what was hardened before it landed](archive/goals/goal-state-cutover-hardening.md),
  [what a window reaches its backend over](archive/plans/what-a-window-reaches-its-backend-over.md).
- **Names:** [names that state their contracts](archive/goals/goal-naming-conventions.md),
  [plugins to surfaces](archive/goals/goal-plugins-to-surfaces.md),
  [editor extensions](archive/goals/goal-editor-extensions.md),
  [a pack's own modules](archive/goals/goal-one-way-to-name-your-own-modules.md),
  [imports that name the file](archive/goals/goal-pack-imports-name-the-file.md).
- **Data:** [database operations through the CLI](archive/goals/goal-apack-db-cli.md),
  [live queries](archive/plans/live-queries.md), [the run history's own store](archive/plans/run-history-store.md),
  [storage format 1](archive/plans/storage-format-one.md),
  [field types from shapes](archive/plans/field-types-from-shapes.md),
  [required fields where a tool writes](archive/plans/offline-required-fields.md),
  [EARS on elmdb](archive/plans/ears-on-elmdb.md), [reading from disk](archive/goals/goal-lmdb-only.md),
  [the storage layout](archive/plans/ears-storage-layout.md), [EARS's public API](archive/plans/ears-public-api.md),
  [query efficiency](archive/plans/ears-query-efficiency.md),
  [its readings](archive/references/evidence/ears-query-efficiency.md),
  [attribute filtering](archive/plans/ears-attribute-filtering.md),
  [persistence and write batching](archive/plans/ears-persistence-and-history.md),
  [an engine that stays in memory](archive/plans/ears-in-memory-path.md),
  [value compression](archive/plans/ears-value-compression.md),
  [a cheaper sync on macOS](archive/plans/lmdb-barrier-fsync.md),
  [a compacted copy that crashed](archive/references/evidence/lmdb-compacted-copy-crash.md),
  [the review of #274](archive/references/pr-274-review.md).
- **The terminal:** [one VT core](archive/goals/goal-one-vt-core.md),
  [session ownership](archive/goals/goal-terminal-ownership.md),
  [one interpreter and a view over its rows](archive/goals/goal-terminal-view.md),
  [parity and command blocks](archive/goals/goal-terminal-parity.md),
  [the next features](archive/goals/goal-terminal-next-features.md),
  [what a program says it is doing](archive/goals/goal-terminal-program-status.md),
  [one list of what needs the person](archive/goals/goal-needs-you.md),
  and what those before it showed: [the core](archive/references/evidence/one-vt-core.md),
  [ownership](archive/references/evidence/terminal-ownership.md), [the view](archive/references/evidence/terminal-view.md),
  [parity](archive/references/evidence/terminal-parity.md),
  [the next features](archive/references/evidence/terminal-next-features.md),
  [program status](archive/references/evidence/terminal-program-status.md);
  [version 1](archive/plans/apack-terminal-v1.md), [the package](archive/plans/apack-terminal-as-a-package.md),
  [from xterm.js to Ghostty](archive/plans/xterm-to-ghostty-web.md),
  [the runtime's refactor target](archive/plans/terminal-runtime-refactor-target.md),
  [the Ghostty review](archive/issues/ISSUE-ghostty-integration-review.md),
  [the integration review](archive/issues/ISSUE-terminal-integration-review.md).
- **Checks, tests and builds:** [what the rules cost to learn](archive/references/pipeline-lessons.md),
  [what each flag was measured against](archive/references/pipeline-commands.md),
  [recorded files](archive/references/recorded-files.md), [what a test needs](archive/goals/goal-test-tiers.md),
  [splitting the tier](archive/plans/tier-split.md),
  [tests that fail only when behaviour breaks](archive/goals/goal-test-cleanup.md),
  [where a spec lives](archive/goals/goal-test-placement.md),
  [a spec's path](archive/goals/goal-tests-mirror-source.md),
  [the inventory of 2026-09-25](archive/references/test-inventory-2026-09-25.md),
  [one pack fixture](archive/plans/one-pack-fixture.md),
  [no check that reports nothing](archive/plans/vacuous-assertions.md),
  [one rule set](archive/goals/goal-one-rule-set.md), [one job pool](archive/goals/goal-one-job-pool.md),
  [its plan](archive/plans/test-unit-scheduling.md), [the integration pool](archive/goals/goal-integration-pool.md),
  [the unit suites' cost](archive/goals/goal-unit-suite-cost.md),
  [costs across machines](archive/plans/costs-across-machines.md),
  [the validation budget](archive/plans/validation-feedback-budget.md),
  [only what a change can break](archive/plans/affected-selection.md), [a key for each spec](archive/plans/per-spec-stamps.md),
  [the native half in two even jobs](archive/plans/native-shard-balance.md),
  [a test that built a pack on each run](archive/issues/ISSUE-app-step-credentials-prebuild.md),
  [five tests that failed on a busy machine](archive/issues/ISSUE-load-sensitive-timing-tests.md),
  [the app on Windows 11](archive/references/windows-11-acceptance.md),
  [one action cache](archive/plans/one-action-cache.md), [observed inputs](archive/plans/observed-inputs.md),
  [reproducible builds](archive/goals/goal-reproducible-builds.md),
  [the platform roadmap](archive/plans/platform-modernization-roadmap.md),
  [the development loop's readings](archive/references/evidence/dev-loop-freshness-2026-11-04.md),
  [application performance](archive/references/evidence/2026-10-30-application-performance.md).

## Document lifecycle

Keep current decisions and requirements in place. When a decision changes, reconcile the affected
phase, acceptance criteria, startup prompt and dependent plans in the same change; preserve the old
reasoning in evidence. Repair both incoming and outgoing links when moving a document.

Deferred goals and plans stay in their respective directories with an explicit status and a condition
for reconsideration. Deferral is not permission to start work. Rejected proposals belong in the archive
with their reasons; historical rejected/deferred decision collections may remain together there.

When implementation finishes, document its resulting contract in the reference docs,
record closure evidence, and archive the goal and completed plans. A completed proposal must not be
the only account of current behavior. Do not archive unfinished requirements as completed or lose them
when absorbing one goal into another.

See [goal authoring](goals/README.md) for the template and [documentation rules](AGENTS.md) for upkeep.
