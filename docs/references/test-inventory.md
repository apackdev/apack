# Where a spec goes

The rules for placing a test, and the vocabulary for judging one. What each `tests/` directory at the repo root owns is
in the [test placement guide](../../tests/README.md). Nothing here counts specs or prices them: a run of a suite prints
its files, and `npm run spec:dry` prints what they last cost on this machine.

## Where a spec lives

**A spec's path under `tests/` mirrors the source path it covers.** `src/features/brain/be/trigger-dedupe.ts`
is covered by `tests/features/brain/be/trigger-dedupe.spec.ts`. Exactly, rather than collapsed, because
exact is checkable and collapsing is a judgement call per file: `internal-repo-checks/tests/spec-placement.spec.ts`
fails a directory under `tests/` that names no directory or module under `src/`.

- **A directory never denotes a level, a cost half, or a history.** No `unit/`, no `integration/`. Which half a spec
  runs in is its filename's suffix and nothing else, since two mechanisms for one fact drift apart.
- **Support directories carry a `_` prefix**: `_support/` for helpers and fixtures. The prefix is what tells a reader,
  and the guard, that it is not claiming to mirror anything.
- **A spec covering several modules mirrors the entry point it drives**, not a new directory for things that span two.
- **No package colocates.** No config includes a spec under `src/`, so one there would never run;
  `specFiles` ([`scripts/lib/spec-halves.ts`](../../scripts/lib/spec-halves.ts)) walks `src/` all the same, so that
  `spec:dry` lists it.

**Which half a spec is in is a decision, declared by its filename**, never derived from a measured cost: the same spec
reads differently in each half's pool.

| Suffix | Half | What it is for |
|---|---|---|
| `.spec.ts` | fast | everything that needs neither of the others; the per-change loop |
| `.integration.spec.ts` | integration | real builds, installs and child processes |
| `.native.spec.ts` | native | a captured compiler runtime or a live filesystem watcher, which needs a disposable runner |

A half exists where a package has its config (`CONFIG_BY_HALF`), and gives each test a larger CPU budget than the one
before it (`SIZE_MS`, [`scripts/lib/unit-suites.ts`](../../scripts/lib/unit-suites.ts)). Slowness is reported rather
than adjudicated: vitest prints any test over its threshold under its file, the chain prints each step's slowest tests,
and each unit pool ranks its slowest files per half
([`scripts/lib/spec-durations.ts`](../../scripts/lib/spec-durations.ts)). A spec whose header carries
`// @slow: <reason>` is held to still being in its half's slow tail, the one direction load cannot fabricate, since it
inflates a duration and never shortens one.

## Categories

What a check may read is root `CLAUDE.md`'s [*What a test may read*](../../CLAUDE.md#what-a-test-may-read), and
`npm run check:tiers` enforces it.

| Category | Where | Reads |
|---|---|---|
| **Package unit** | most of every `tests/` | its own package's source, the in-memory runtime, fakes |
| **Contract over build output** | `apack-cli/tests/build/`, `default-setup/tests/content/` | the built `@apackdev` packages, a pack's `dist` |
| **Command / process** | `apack-cli/tests/commands/`, `apack-cli/tests/harness/` | real builds, installs and child processes |
| **Repo tooling** | `@app/internal-repo-checks` | the chain table, `scripts/`, the tracked tree |
| **Published packages** | `@app/internal-publish-checks` | the packed tarballs, installed in a consumer |
| **App runtime** | `packages/server/tests/runtime/` | the composed runtime over a temp data dir |
| **Fixture pack** | `tests/packs/*` | a pack built and tested as a third party would |
| **E2E** | `tests/e2e/` | the built app, real Electron |

## Verdict classes

| Verdict | Meaning |
|---|---|
| `KEEP` | guards a regression path nothing else covers |
| `TRIM` | guards behaviour, also pins incidental detail |
| `MERGE` | overlaps another test; fold them |
| `MOVE` | right assertion, wrong level or package |
| `DELETE` | cannot fail meaningfully, or something cheaper fails first |

The standing criteria are [`goal-test-cleanup.md`](../archive/goals/goal-test-cleanup.md)'s Decisions 1–10, in
particular **Decision 10: a duplicate that names the level it adds is not a duplicate.**

`MOVE` is the class that accumulates on its own. The other four are written wrong once; a misplaced spec is
written *correctly* and then left behind when the code moves.

### Mechanical signals

Cheap greps that flag a candidate. None is a verdict on its own; they narrow reading.

| Signal | What it catches |
|---|---|
| `msg-pinned` | an assertion on a string literal of 45+ chars: a whole message, not the part a user acts on |
| `count-pinned` | `toHaveBeenCalledTimes(n)` / `toHaveLength(n)`: a count that is not the behaviour |
| `no-product-import` | the spec references no product module at all |
| `tests-fixture` | asserts something about an allowlist, fixture or the spec's own scanner |
| `dupe-title` | the same test title in more than one file |
| `type-only` | `typeof x === 'function'`: the type system's job |

**`dupe-title` over-reports.** It compares `it(` titles without the `describe` above them, so a property asserted of
three different things reads as three copies. Read a hit with its describe, which is what names the level.

Provenance (`git blame` on the `it(` line) answers *what was this for* when intent is unclear. It is **not** a filter:
the share of tests carrying a signal is about the same whatever type of commit wrote them.

## Guards that hold placement

A guard is what makes a rule survive the next refactor; prose does not. These fail when a placement rule breaks, and
all of them live in `@app/internal-repo-checks`:

- **`repo-check-boundary.spec.ts`**: a spec whose subject is a repo script lives in `@app/internal-repo-checks`, and
  that package holds nothing else.
- **`spec-placement.spec.ts`**: a package with a `src/` has a suite, a spec's directory names one under `src/`, a spec
  about the published packages lives in `@app/internal-publish-checks`, and no spec reads another package's tree by a
  relative path. Each has its own list of exceptions with their reasons.
- **`suite-timeouts.spec.ts`**: no config or test buys itself more CPU than its half allows without a listed reason.
- **`chain-inputs.spec.ts`**: the chain reads every tracked source file, and a pool step and its projects cache on the
  same inputs.

The survey these rules came from is in
[the archive](../archive/references/test-inventory-2026-09-25.md).
