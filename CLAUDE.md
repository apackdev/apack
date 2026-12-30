# CLAUDE.md

This file guides Claude Code (claude.ai/code), and everyone else who works on the code in this repository.

It is loaded into every session, so a new lesson goes in here once, as a rule in the imperative, and what it rests on
goes into `docs/`. There is deliberately **no line-count gate**: that would be a figure with no decision behind it. The
guard is this paragraph.

## What this is

apack is a programmable desktop workspace (Electron, Vue 3, TypeScript). What a person uses in it is a feature of a *pack*.
It ships one pack, `packages/default-setup`, and loads it as it loads any other; its own features are the pack `host`.

| Workspace | Holds | May import |
|---|---|---|
| `packages/sdk` | what a pack is written with: definitions, typed data, asks and events, what a component uses | nothing of ours |
| `packages/ui` | the kit: controls, editors, colors, formats | sdk |
| `packages/pack-format` | what a built pack is and how one is read: by the app, the tools and whoever lists packs | sdk |
| `packages/host` | what packs run on: bus, live views, loader, settings, secrets, services, migrations; the features of `host`, the shell's state among them | sdk, pack-format |
| `packages/tools` | the `apack` command, a pack's compiler, and what a pack is tested with (`@apackdev/tools/testing`) | sdk, ui, pack-format, host |
| `packages/default-setup` | chat (`threads`, `agents`), `flows`, `scripts`, `pages`, code (`code`, `sourceControl`, `pullRequests`, `terminal`), `browser` | sdk, ui |
| `packages/server` | the backend process: starts the host, serves windows and local tools | sdk, pack-format, host |
| `packages/renderer` | the window: it draws the shell around the features (toolbar, headers, search) and the pages of `host` (Settings, Developer) | sdk, ui, host |
| `packages/main`, `preload` | Electron's main process, and a page's bridge to it | sdk; main also host |
| `packages/internal-*` | the specs of `scripts/`; the Node and Chrome that Electron carries | |

A feature is the folder `src/features/<name>`, and its specs are at the same path under `tests/`. Lint refuses an import of a
package that the manifest doesn't name, and `apack pack validate` what no pack may take: the host or `@elmdb/ears`. What a
running app has one of (the data, the bus, the packs, a service) the host binds; what is done with it is SDK code, written
once for the app, tests and tools.

## How the parts talk

One backend process holds the data, and each window is a process of its own. Between them is one link over an Electron
`MessagePort`; a local tool has the same over a private socket. No TCP port is open.

| | |
|---|---|
| `ask(feature, name, args)` | runs that command of the feature. Whoever asked, and nobody else, gets an `Outcome`: the answer or a refusal |
| `tell(feature, event)` | an event for the feature's machine, which nothing answers |
| `useFeature(feature).view.<name>(args)`, a machine's `follows` | what a view answers, now and after every commit that changes it |
| `broadcast`, `sendToWindow` | an event from the backend to a surface, in every window or in one |

- A result is an ask's answer, never a broadcast. No event carries an id to match an answer by.
- A pack names its own features by their name and the app's as `host/<feature>`. Each runs as `<pack>/<feature>`.
- No feature imports another's frontend: what it has for others is its commands, its views and the events its surface takes.
- A pack knows the user's API keys by name: the value of a key never leaves the backend, and goes into no event and no log.
  A pack keeps secrets of its own (`ownSecrets`), which no other pack can read. A model is called with the key the user
  chose, never one from the environment.

The header of `packages/sdk/src/events/index.ts` has the rest.

## How a feature is written

A feature is a folder with a `feature.ts`, which the pack's `pack.ts` lists (`features: { scribbles }`). `// …` stands for
what is left out here:

```ts
// tests/packs/bundled-ui-pack/src/features/scribbles/feature.ts
import { create, destroy, get, query, transact, update } from '#generated/ears.ts';
// …
export const Scribble = entity({ title: text(), body: text({ default: '' }) }, { search: ['title', 'body'] });

export const scribbles = defineFeature({
  description: 'Short notes, written in an editor the pack ships itself.',
  entities: { Scribble },
  settings,
  surface: {
    label: 'Scribbles',
    icon: 'NotebookPen',
    page: './page.vue',
    opens: ['Scribble'],
    palette: [{ id: 'new', title: 'New scribble', event: { type: 'PAGE.RUN', name: 'new' } }],
  },
  views: {
// …
    byId: ({ id }: { id: IdOf<'Scribble'> }) => get(id),
  },
  commands: {
    add: () => create('Scribble', { title: 'Untitled' }),
    save: (
      { id, changes }: { id: IdOf<'Scribble'>; changes: ChangesOf<typeof Scribble> },
      { refuse }: CommandScope<'not-found' | 'untitled'>,
    ) => {
      const scribble = get(id);
      if (!scribble) throw refuse('not-found', 'This scribble was deleted');
// …
    },
// …
  },
```

Its `page.vue` takes `const { view, run } = useFeature('scribbles')` from `#generated/fe.ts`: `view.byId({ id }).data` stays
current, and `await run.save({ id, changes })` is an `Outcome`.

- Queries and writes are synchronous: never `await` one. A plain command is one unit: all of it is written, or nothing
  when it throws. An `async` one opens a unit for each write (`transact`).
- What goes on over time is a state machine: the feature's `system` in the backend, or its surface's `state` in the
  window, drawn in the main area (`canvas`) and the one beside it (`panel`).
- A screen is made of the kit and the theme's colors. Lint refuses a control or a color made by hand.
- The build writes `#generated/*` from the definitions. Never edit it.
- [How packs are written](docs/authoring-packs.md) has all a feature can have. A new pack goes into `packs/`, which git
  ignores: in `packages/` the checks take it for one of the app's.

## Data

The app's data is one folder: the database (EARS, typed entities and the relations between them, over elmdb), run history,
installed packs, encrypted keys, what was typed and isn't saved. Only `resolveAppEnvironment` (`@apackdev/sdk/utils`)
says where it is and which app this is: read no `NODE_ENV`, `PLAYWRIGHT_TEST` or platform path for that. A process that
was told neither throws rather than fall back to production. A server started by hand gets a **copy** of the data.

`npm run dev` has its data and logs apart from an installed app's ([where](README.md#where-its-data-is)), and in a linked
worktree a *profile* of its own, whose folder it prints. `npm run db:reset -- --force` empties it, the API keys too.

## Commands

| | |
|---|---|
| `npm ci` | all a checkout needs: no Rust, no other checkout. Node 24, from 24.12 on, and npm 11 or newer |
| `npm run dev` | the app from source, following your edits; `dev:inspect` with Node's debugger |
| `npm run dev:eval -- 'return …'` | one question to the app `npm run dev` holds; also `dev:query`, `dev:state`. It exits 3 while no app is up: wait on the exit code, never on what was printed |
| `npm run dev:drive -- drive/x.ts` | the built app driven by a script: click, read its state, take pictures ([drive](drive/README.md)). Look at what you changed this way; nothing gates on it |
| `npm run build:app` | the packages, the shipped pack and the app, each if it changed |
| `npm run spec -- <file, folder or part of a name>` | the specs that reach it; with no name, those your uncommitted changes reach |
| `npm run check` | before a commit: types, lint, format, what holds of the whole repository, and those specs |
| `npm run chain` | when done: every check. `--dry` says what would run and why, `--only 'typecheck:*'` runs some |
| `npm run test:e2e -- <file>` | end-to-end specs, over a build of what changed |
| `npm run format:fix` | formats everything, before a commit |
| `npm run db:query -- "<code>"` | the development app's data; also `db:exec`, `db:inspect`, `db:repl`, `db:reset` |
| `npm run measure`, `stress` | what a command costs, as a figure to quote; a command run under load |
| `npm run janitor` | keeps the build caches of the Rust checkouts beside this one (elmdb's, apack-terminal's) in bounds, every hour once `janitor:install` ran |

`npm run` lists the others. `:check` compares a committed file that is derived, `:update` rewrites it, `:fix` rewrites
source.

## What to run after a change

`npm run spec` while you work, `npm run check` before a commit, `npm run chain` when you are done. The chain costs what you
changed: a check runs when something it reads has other content than when it last passed, in any worktree.

- `scripts/lib/steps.ts` says what each check reads, so nobody has to work out which suite covers an edit. Name there a
  file that a spec opens by its path, or its pass is worth nothing: `npm run chain -- --sealed` finds one that is missing.
  The way out is to declare it, never to delete the check. A spec about the whole repository is a `*.tree.spec.ts` and
  names nothing: `check:tree` runs it after every change that isn't to a document.
- `npm run check` runs the types, lint, format, derived files and guards that your change reaches, then the specs that import
  it: seconds for a document, a minute and a half for a component on a busy Mac (2026-12-23). What passed before on the same
  content is only counted. After a failure, which names the file with all of its output, nothing starts any more. It exits 1
  when something failed, 2 when it could not start.
- It and `npm run spec` end by naming the suites that read what you changed without importing it, as the command that runs
  them.
- A document moves `check:links` and `check:words` and nothing else.
- After adding a module to the kit, or removing one: `npm run exports:update -w @apackdev/ui`. A committed file that is
  derived is derived again and compared on every run: give it no hash of its inputs and no recorded measurement.
- **Automatic CI is disabled, on purpose:** `ci.yml`'s `push` and `pull_request` triggers are commented out while this is a
  single-contributor repo. Do not report their absence as a failure or enable them. Cite the results you have.
- **CI may fail a check, never a clock.** A stuck process is ended for doing nothing, a spinning one for the CPU it spends.
  What waits for another process uses `answerWhileWorking` (`@apackdev/sdk/progress`), never a fixed reply time.
  Any other deadline on the clock says why on the line above it, or lint refuses it. Do not gate any of this on
  `process.env.CI`.

## Keep validation bounded

- Before a broad run, say what it must prove and which checks cover that.
- After a failure, read the log the run names and reproduce that one case. No broad run to diagnose it, and none after the
  repair: the suite that caught it proves it. Run more only for a gap you can name.
- A failure that comes back undiagnosed: stop, and report the blocker, the evidence and the next step.
- Keep unrelated failures apart, and do not turn validation into a tooling project.
- Do not change deadlines, assertions or input scope merely to obtain a pass, and never raise a budget to get one.
- A focused pass is not the broad one: say what has not run. Commit each checked step before you go on.
- What only Windows shows goes to the [development VM](docs/references/guides/windows-development-vm.md), what only Linux
  shows to [`npm run test:linux -- <command>`](docs/references/guides/docker-storage.md): one owner at a time, the VM
  deallocated when idle. Final acceptance is the whole chain on clean macOS runners:
  `gh workflow run ci.yml --ref <branch> -f strict_chain=true`.
- Stop testing at once if other apps on the Mac stop launching: keep the evidence and change no macOS security setting. The
  cause is unproven ([the incident](docs/archive/references/evidence/build-input-snapshot-proof.md#macos-launch-policy-investigation-2026-10-17)).

## Backward compatibility

**There is none to keep, and assuming otherwise is the more expensive mistake.** Change a signature, a definition, a
published export or a stored field's name outright, and migrate every caller, test, fixture, template and document in the
same change. No dual read, no alias, no deprecation window, no shim. It rests on a fact: no pack exists outside this
repository, and the packages one would need are published nowhere. **Revisit this when a third-party pack can be installed
from a registry.**

- **Stored developer data is not a compatibility requirement.** The app reads no old format, and says nothing of a row
  that was stored before a field had its name and so lacks it: reset your own data then. The lead developer's is converted
  by hand, on a copy. The settings of a disabled or uninstalled pack are kept: that is how the app works.
- **Every version is 1 until a release has users**, here and in the libraries of ours: what the data, a backup or an export
  is stored as, what a built pack says of itself and where its files lie (`PACK_SNAPSHOT_FORMAT`, `PACK_LAYOUT_VERSION`),
  and the terminal broker's `PROTOCOL_VERSION`, which comes with `@apackdev/terminal-view`. A change edits the format in
  place: no bump, no upgrade step. The first release that ships to people other than us locks them. From then on a change
  to what people have stored is a [migration](packages/host/src/migrations/CLAUDE.md). Until then the packages' own
  versions are the only ones that move.
- **Nothing is named for a generation**: no `FooV2`, no `foo-v2.ts`, no "elmdb 3" or "version 2 of the broker". Say what
  tells two things apart, and where one replaced the other, delete the other.

## Release metadata

Do not edit release/version metadata unless the user explicitly asks for a release or version bump. This includes `package.json` version fields, `package-lock.json` root package versions, app version constants, release notes, changelogs, and generated release files. The release process owns those changes.

## Third-party notices

Never exclude a license, notice or copying file in `electron-builder.mjs`: the packaged app carries every notice its
dependencies ask for. Code adapted from someone else is credited: name the file in `ADAPTED`
(`scripts/lib/third-party-notices.ts`), with its license under `build/licenses/`. What a build refuses, and what to do
then: [releasing](docs/references/RELEASE.md).

## Naming

- `get`/`set`/`delete` for keyed stores, `find` for a search, `getOrThrow` where absence throws. `read` reads disk, `fetch`
  crosses the network, `load` loads code, `resolve` computes an answer.
- `Args` for what an operation takes, `Scope` for what surrounds it, `Environment` for what a process was started with. An
  exported type is named for its owner: never export a bare `Context`.
- Name a thing for what it is or holds, and judge the name where it is used.
- A feature's frontend half is a *surface*, its backend half a *system*. *Plugin* is ProseMirror's, a bundler's or another
  program's own word, so never find-and-replace over it: `npm run check:words` finds a surface called one.
- An *artifact* is what a chat shows beside it, a *build* is compiled output, a *release file* is downloaded, a *recorded
  file* is committed and derived.
- `untyped` in front of a typed helper's name is the same without the compiler's check. `_` in front of an export: only the
  host may use it. A parameter left unused may start with `_`; code nobody uses is deleted.

## Comments and guides

**A comment is for whoever opens the file cold, not for whoever reads the diff.** It says what is true now and why, never
what was: that is the git log's. One that gives a past failure as its reason says what prevents it now. A figure stands in
prose where it sizes a choice, with its date and conditions. Guides follow the same rules, and are short and plain.

## Rules that pay for themselves

- Measure before you optimize, and before you believe someone's measurement. Measure the build that ships, not what a dev
  loader compiled. Read a concurrent pipeline with a CPU profile: the times of its stages overlap. Keep readings; do not
  decide with them.
- Ask the running app before you read the source a second time; an end-to-end run leaves its log in `.apack/tests/results/`.
  Decode a stack trace with source maps instead of running a suite to find it.
- A mutation check is worth more than a second run, but never make one of code that signals or ends a process: on this
  machine the signal [arrives](docs/references/worktree-development.md#what-every-session-shares).
- A test that fails for every correct rewrite tests the code and not what it does, and no test reads source text.
- A check that reports nothing may have looked at nothing: derive its subject and refuse an empty one. One that can't fail
  today needs a case that makes it fail, or a comment naming the edit that would.
- A partial result says so, never silently.
- Follow an event; no polling, and no timer in its place. Where nothing reports a change, say that once, where you wait.
- Offer choices with what each costs. An elaborate rework is not the default
  ([one that was turned down](docs/issues/ISSUE-dev-loop-file-watching.md#the-rejected-plan-and-why-it-is-weak)).
- A test that passes only on a quiet machine is a defect. Prove its repair with `npm run stress`.
- A spec belongs in `tests/e2e` when it needs the real processes and a change could break it.
- A cache needs a key that can't go stale, or a scope in which it can't. A way to clear it is neither.
- A list and its type are one declaration: `const XS = […] as const; type X = (typeof XS)[number]`.
- No `any`. A relative import names the `.ts` file.
- The types of EARS data are change-controlled: fix the call site, never widen them. Read
  [TYPED-EARS.md](packages/sdk/TYPED-EARS.md) before you change one.
- The app's own configurations resolve our packages to source (`@apackdev/source`). A pack's never does: every pack is built
  against `dist`, the shipped one too.

## Parallel editing sessions

Use the current checkout by default. Make a branch and worktree of your own when asked to, or when isolation is clearly
needed: `npm run session:new -- <name>`, and do everything there. Never share `node_modules`, generated output or the
staging index between worktrees. **Never have two worktrees on one branch**: a commit in one leaves the other showing a
change nobody made.

Other sessions, and the app somebody works in, are on this machine beside you
([what you share with them](docs/references/worktree-development.md#what-every-session-shares)):

- Never `git stash`: all worktrees have one stash between them. Commit on your own branch.
- End a process by the pid you were given when you started it, never by its name or a pattern.
- An app you start has data of its own: its worktree's profile, or `APACK_USER_DATA_DIR`. Share one only when asked. Never
  read or write `~/Library/Application Support/apack` or `~/Library/Logs/apack`.

Before combining branches, run `npm run session:check -- <branch> [branch...]` from a clean checkout of the target. Merge
only the commits it tested, and run it again when one moves. Merge only when asked, and ask before you delete a remote
branch. A pull request is never a draft, and neither it nor a commit has an attribution line: no `Co-Authored-By`, no
"Generated with", no link to a session.

## Other repositories

elmdb, EARS and `@apackdev/{state,link,clock,orderings,git,terminal,terminal-view}` come from repositories of their own, as
the tarballs of a release. A manifest names the version; the root's `overrides` alone say which release. A change to one is
made there and arrives with `npm run deps:pin -- <repo> <commit>`. To work on both at once, `npm run deps:local -- <repo>`
takes a sibling checkout, which must be built; `deps:released` undoes it. Never commit a `file:` override: CI cannot
resolve it.

The database is elmdb: [its decisions](https://github.com/apackdev/elmdb/blob/main/docs/architecture/api-decisions.md) say what each
call does and why. The main branch of apack-state tells of a rewrite this app doesn't install. What it installs is described
on the branch `legacy`: [state machines](https://github.com/apackdev/apack-state/blob/legacy/docs/design.md). What it installs
of apack-terminal is on that repository's `master`: [the terminal broker](docs/references/broker.md) links to what describes
it.

## Where to read on

Each package has a `CLAUDE.md` with what whoever changes it must know. [docs/README.md](docs/README.md) lists references,
goals and plans. [tests/README.md](tests/README.md) says where a spec goes. What these rules cost to learn is in
[pipeline-lessons.md](docs/archive/references/pipeline-lessons.md).
