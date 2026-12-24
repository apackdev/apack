# Contributing

This repository holds the apack desktop app, the packages packs are built on, and the pack the app ships.
[Build a pack](README.md#build-a-pack) says where to start with one of your own.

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
npm run check    # before a commit: those specs, and the types, lint and format of what changed
npm run chain    # when done: every check, in dependency order; a step whose inputs have not changed is skipped
```

`npm run chain -- --dry` says what would run and why.

A module added to the UI package, or taken out of it, needs the package's list of entries written again:
`npm run exports:update -w @apackdev/ui`, committed with the change.
[What to run after a change](CLAUDE.md#what-to-run-after-a-change) says more.

## Read before changing code

- [CLAUDE.md](CLAUDE.md): the architecture, the naming rules, and what to run. It is written for coding agents and
  holds the rules people follow too.
- A package's own `CLAUDE.md`, beside its `package.json`, for how that package works.
- [docs/authoring-packs.md](docs/authoring-packs.md): how a feature is written, which the shipped pack's are too.
- [docs/README.md](docs/README.md): the map of the rest: references, goals and plans.

## Open a pull request

- Work on a branch and open the pull request against `master`. `npm run session:new -- <name>` creates a branch in a
  worktree of its own, for work that must stay apart from your checkout
  ([worktree development](docs/references/worktree-development.md)).
- CI does not run by itself on a push or a pull request, so say which checks you ran and what they reported. The CI
  workflow can be started by hand for the platforms you don't have.
- Leave version numbers, changelogs and release notes alone: the release process owns them.
