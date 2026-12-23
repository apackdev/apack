# Contributing

This repository holds the apack desktop app, the packages packs are built on, and the pack the app ships. To
build a pack of your own instead, start with [pack authoring](docs/public-facing/getting-started.md).

## Set up

You need the Node.js and npm versions the root `package.json` declares under `engines` (Node 24 LTS and npm 11 or
newer), and Git.

```sh
npm ci
npm run dev
```

`npm run dev` builds what the app needs, starts its watchers and opens it. The [README](README.md) has the other
ways to run it.

## Check a change

```sh
npm run spec     # while working: the specs your uncommitted changes affect
npm run chain    # when done: every check, in dependency order; a step whose inputs have not changed is skipped
```

`npm run chain -- --dry` says what would run and why. On a Mac the chain's native step runs in a Linux container and
needs Docker; `npm run chain -- --no-native` leaves it out, for a change that does not touch the pack compiler.

Some changes need a recorded file regenerated and committed with them: a public export of the SDK or the UI package,
the shipped pack's facade, and its content. [What to run after a change](CLAUDE.md#what-to-run-after-a-change) lists the
commands.

## Read before changing code

- [CLAUDE.md](CLAUDE.md): the architecture, the naming rules, and what to run. It is written for coding agents and
  holds the rules people follow too.
- A package's own `CLAUDE.md`, beside its `package.json`, for how that package works.
- [docs/README.md](docs/README.md): the map of the rest, from pack authoring to references and plans.

## Open a pull request

- Work on a branch and open the pull request against `master`. `npm run session:new -- <name>` creates a branch in a
  worktree of its own, for work that must stay apart from your checkout
  ([worktree development](docs/references/worktree-development.md)).
- CI does not run by itself on a push or a pull request, so say which checks you ran and what they reported. The CI
  workflow can be started by hand for the platforms you don't have.
- Leave version numbers, changelogs and release notes alone: the release process owns them.
