# Where a spec goes

The rules for placing a test, and the vocabulary for judging one. What each `tests/` directory at the repo root owns is
in the [test placement guide](../../tests/README.md).

## Where a spec lives

**A spec's path under `tests/` mirrors the source path it covers.** `src/bus/commands.ts` is covered by
`tests/bus/commands.spec.ts`. Exactly, rather than collapsed, because exact is checkable and collapsing is a judgement
call per file: [`spec-placement.tree.spec.ts`](../../packages/internal-repo-checks/tests/spec-placement.tree.spec.ts) fails a
directory under `tests/` that names no directory or module under `src/`.

- **A directory never denotes a level, a cost, or a history.** No `unit/`, no `integration/`. Which suite a spec
  runs in is its filename's suffix and nothing else, since two mechanisms for one fact drift apart.
- **Support directories carry a `_` prefix**: `_support/` for helpers and fixtures. The prefix is what tells a reader,
  and the guard, that it is not claiming to mirror anything.
- **A spec covering several modules mirrors the entry point it drives**, not a new directory for things that span two.
- **No package colocates.** No config includes a spec under `src/`, so one there would never run: the same guard fails for a
  spec that no suite finds.

**Which suite a spec is in is a decision, declared by its filename**, never derived from a measured cost.

| Suffix | Suite | What it is for |
|---|---|---|
| `.spec.ts` | unit | everything that needs neither of the others; the per-change loop |
| `.integration.spec.ts` | integration | real builds, installs and child processes |
| `.shipped.spec.ts` | shipped | the shipped pack as it is built |
| `.tree.spec.ts` | tree | what holds of every file of the repository; `check:tree` runs them after a change to any but a document |

A package has a suite where it has its configuration (`vitest.config.ts`, `vitest.integration.config.ts`), which
[`steps.ts`](../../scripts/lib/steps.ts) makes a step of. A test may spend the same CPU in any of them, and one that needs
more says so (`cpuBudget`, `@apackdev/testing/vitest`).

## Categories

A suite reads what [`steps.ts`](../../scripts/lib/steps.ts) says it reads: the modules its specs import, and the files one
opens by its path, which are named in `ALSO_READS`. `npm run chain -- --sealed` refuses the others, on a Mac.

| Category | Where | Reads |
|---|---|---|
| **Package unit** | most of every `tests/` | its own package's source, the in-memory runtime, fakes |
| **Contract over build output** | `apack-cli/tests/build/`, `default-setup/tests/content/` | the built `@apackdev` packages, a pack's `dist` |
| **Command / process** | `apack-cli/tests/commands/`, `apack-cli/tests/harness/` | real builds, installs and child processes |
| **Repo tooling** | `@app/internal-repo-checks` | the steps of the chain, `scripts/`, the tracked tree |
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

A guard is what makes a rule survive the next refactor; prose does not. Two are specs of `@app/internal-repo-checks`, and
the rest are rules of the linter ([`scripts/lint/`](../../scripts/lint/index.ts)), which say why at the line they find:

- **`spec-placement.tree.spec.ts`**: a package with a `src/` has a suite and vitest finds every spec, a directory of specs
  is named after the source they are about, and one that lists the repository's files is a `.tree.spec.ts`.
- **`steps.tree.spec.ts`**: an edit of a document or of a feature runs what it should and no more, and no step reads a file
  that is gone.
- **`apack/imports`**: what a spec imports from another workspace, or by a path that leaves its own, is something its suite
  reads.
- **`apack/test-waits`** and **`apack/clock`**: a test waits for the thing itself and never by the clock. A line that may says
  so, with its reason, where it does.

The survey these rules came from is in
[the archive](../archive/references/test-inventory-2026-09-25.md).
