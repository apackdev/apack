# @app/internal-repo-checks

The specs about the repository itself: the scripts under `scripts/` and `build/`, and what has to hold in every file of
it. Nothing here is published or part of the app. It is a workspace because a spec has to be in one.

## What belongs here

- A spec about one package is in that package, where a change to the package finds it.
- A rule about code, an import or a template is a lint rule of our own (`scripts/lint/`, with its spec in `tests/lint/`), and
  one about a word goes in `scripts/check-words.ts`. Each of those answers with the file and the line. Where code has a reason
  to break one, it says so after the directive: `-- <reason>`.
- A spec that asks something of the whole repository is a `*.tree.spec.ts`. These run in a step of their own,
  `check:tree`, after a change to any file but a document: with `npm run check`, `npm run typecheck` and the chain, and
  not with `npm run test:unit`.
- A spec that starts a compiler, a build or a tree of processes is a `*.integration.spec.ts`.

## How a check here is written

- **Its header says what it holds and why.** Whoever it stops opens that file, so this guide lists none of them.
- **It takes what it looks at from where that is declared**: `WORKSPACES` (`scripts/lib/steps.ts`), the files of the working
  tree (`repoFiles`, `tests/_support/repo-files.ts`), a manifest. A list written beside it goes stale without a word.
- **Finding nothing to look at is a failure** (`population`, `@apackdev/sdk/testing`): it would pass otherwise, and look like
  a check that found nothing wrong.
- **One case shows it failing**, on an offence it plants. What it reads as text matches a comment too, so it reads syntax
  where the two can differ (`tests/_support/config-code.ts`).
- **An exception is named with its reason**, and is a failure itself once nothing needs it.
- **What any other spec opens by a path is said in its suite's step** (`scripts/lib/steps.ts`). For a file no step names,
  the chain goes on with the last pass; `npm run chain -- --only <step> --sealed` refuses the step such a file.

## What to use

- `REPO_ROOT` (`@apackdev/host/build/packages-built`), never a count of `..`.
- `await packagesBuiltOrRefuse()`, from the same file, at the top of a spec that reads the built packages: it refuses
  packages that are not built from the source that is there, where the spec would have passed over them.
- `tests/release-scripts.test.sh` and `tests/release-beta-rule.test.sh` cut releases and undo them in a scratch
  repository. No step of the chain runs them: run them by hand after a change to `build/release/`, as the strict run in
  CI does.
