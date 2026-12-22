# Content parity (`tests/content/`)

**`npm run spec` knows these specs cover `src/content/`.** The edge runs `src` -> `apack pack build` ->
`dist/*.content.json` -> the goldens here, which no module graph can see, so it is a declared route
(`packBuildEdge`, `scripts/lib/spec-plan.ts`): naming a content item source prints what covers it, and
`npm run spec:full -- <that file>` builds the pack and runs this directory. An apply *helper* that specs
import directly is still answered by the walk, with these named beside it.

## What this is

Writing is the step that writes a pack's shipped content — notes, library documents, actions, prompts, flows —
into a user's database, and then *keeps doing it* on every upgrade without destroying what the user changed. That
second half is the hard part, and it is what these specs exist for.

They compile default-setup's real content sources, import them into a scratch database the test discards — never the
user's — and compare the rows that ended up there against a committed snapshot in `__golden__/`. One question: **does writing still produce
the database it produced before?**

The goldens were first recorded from the pipeline that preceded the generic content compiler, which is why they are a
recording rather than hand-written expectations. See `docs/public-facing/content.md` ("The four stages") for the
vocabulary — *content* is the content, *import* is the act — and `src/content/CLAUDE.md` for authoring.

## The specs

| Spec | What it holds |
|---|---|
| `content-parity.spec.ts` | the gate itself: fresh content and re-applies in each import mode, against `__golden__/` |
| `applied-content.spec.ts` | what an apply records for all of this pack's content, and what a second one then decides |
| `edited-rows.spec.ts` | an entity the **user edited** survives a content change — the apply skips it and names the part |
| `edited-flows.spec.ts` | the same for flows, matched by content key rather than label |
| `notes-change-tracking.spec.ts` | notes' own change-tracking rules (goal-generic-content-compiler Decision 10) |
| `dependent-pack.spec.ts` | another pack writing through *default-setup's* formats and hooks gets the same rows |
| `harness.ts` | compiles, runs, and snapshots rows with ids and timestamps normalized |

**Two ways to run the content, and a spec has to pick the right one** (`harness.ts`). `apply()` is an
**import** — no record, which is the user asking for the pack's content back — and it is what the goldens are
recorded through, because a scenario that applies one fixture version over another is about the import modes.
`applyContent()` is an **apply**, carrying forward what the last one wrote, which is how the app's boot runs it:
a spec about what the user's edit survives needs that record, because an apply with no entry for an item
*adopts* it. Using `apply()` for an edit case is the mistake to watch for — it passes for the wrong reason,
since nothing told the run which part of the item the user had changed.

## What goes in the golden, and what must not

This is the part that is easy to get wrong twice, so the rule is explicit:

**Record what a deliberate change moves. Leave out what any change moves.**

| Field | In the golden? | Why |
|---|---|---|
| `label`, `description`, `category` | yes | move only when someone means them to |
| `input` / `inputs` (the parameter schema) | yes | a contract; a silent change to it is exactly what this should catch |
| relations, media, counts, display order | yes | the shape writing produced |
| `actionFn` / `templateFn` (compiled body) | **no** | changes on every edit to the source |
| an action's, a prompt's or a note's `contentHash` | **no** | hashes what the compiler wrote, so it changes with the body — *and* with a bundler or TypeScript upgrade where nothing was edited |

`content-parity.spec.ts`'s `forGolden` records an action or prompt **by exclusion** — everything except the compiled
body and its hash — so a field added to an action later is covered without anyone remembering to add it.

### Why the volatile fields are left out

With them this would be a build-output lock wearing a parity test's name. An action inlines its `_helpers/` at compile
time, so an edit to one helper moves the row of every action that imports it, a cosmetic edit included. A test
that fails on every correct change stops being read; you re-record reflexively and the signal is gone.

What the exclusion does *not* cover is that the compiler emitted a usable body and a hash at all.
`compiled-bodies.spec.ts` beside it does: every action and prompt has a non-empty body that parses, and a hash of the
compiler's shape. That check is stable under content changes and catches the failure that is
otherwise silent — the content imports, the row looks right, and the action dies when a flow reaches it. What a row
with no hash means — it is the user's for good (`packages/apack-sdk/src/content/merge.ts`) — is the applier's rule, and
its spec's.

## When the golden legitimately moves

Any change to what writing *produces*: a new or removed action, a renamed label, an edited description or parameter
schema, a change to the applier or a format.

```bash
npm run content-parity:check  -w @app/default-setup    # compare
npm run content-parity:update -w @app/default-setup    # re-record, deliberately
```

Re-recording rewrites a **test expectation**. It changes no user data and needs no migration. What reaches users is
a new `contentHash` from the compile stage, and the applier updates only rows the user never edited — so read the
diff, confirm it is the change you meant, and commit it with the change that caused it. Never hand-edit a golden.

Note the split: the `v1`/`v2` scenario goldens content fixture sources in `packages/default-setup/tests/_support/fixtures/`, so
only a change in *writing* moves them. `default-setup.json` follows the pack's own sources, so it also moves when
content does.

## Why the goldens are hand-rolled, and stay that way

`checkGolden` reads and writes the files itself, switched by `UPDATE_CONTENT_GOLDEN`. Vitest's own file snapshots
and their `-u` could replace that, and don't, because:

- **It would lose a check.** Outside CI, which this repo doesn't gate on, vitest writes a *missing* snapshot and passes
  the test. `checkGolden` fails instead, which is what you want when a scenario is added and nobody recorded its
  golden. Keeping that with vitest's takes a flag or a config knob, which is the custom code the swap would be meant to
  delete.
- **It would be the only one.** No spec in this repo uses vitest snapshots, while its recorded files (`api`,
  `facade`, `exports`, `schema`, and these) share one shape: a committed file and a `<name>:check`/`:update`
  script pair. A framework-owned mechanism here would be another thing to learn, not a convention joined.
- **The diff is already better than a snapshot's.** These are committed files, so the readable diff is `git diff`
  after re-recording — which is the documented workflow. A failure message only has to point at it, and it does.
- **The format is load-bearing.** `notes-change-tracking.spec.ts` reads these files as input data, so a swap would
  have to write byte-identical JSON through a pre-serialized string, giving up the serializer that is the reason to
  switch.

One inconsistency is real and forced: the sibling files take a CLI flag (`--check`, `--local`) and this one
takes an environment variable, because vitest owns `argv`. `content-parity:update` hides that, so the flag convention
holds at the script level where it is read.
