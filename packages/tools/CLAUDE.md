# @apackdev/tools

The `apack` command line: what a pack's author works with (`apack pack …`) and what looks after an installed app
(`apack install`, `open`, `doctor`, `db`, `profiles`). The pack the app ships goes through the same commands as any
other. `apack --help`, and `--help` on a command, say what each takes. Paths here are relative to `packages/tools`.

## Layout

```
bin/apack.mjs          the entry: hands off to the project's own CLI, then runs the bundle or the source
bin/source-hooks.mjs   how a checkout's CLI finds the @apackdev packages' source
bin/app-launcher.sh    `apack` inside the packaged app: the bundle, on Electron as Node
src/index.ts           the process: errors to stderr, exit code 1
src/command-tree.ts    every command, its help and what it takes; a command's module loads when it runs
src/command-args.ts    the refusal of an argument a command doesn't take
src/utils.ts           the pack a command is in, the data dir it means, versions
src/commands/          one module per command; add/ per `apack pack add` entity, db/ per `apack db` command
src/build/             the build, the development loop, and the rules a pack is held to
src/pack-build/        a pack read and compiled: its definition, its typed doors, its content
src/testing/           what a pack is tested with, a bundle of its own (its own guide)
src/app/               the app a command runs against, its data dirs, and what a session holds
templates/             the files `init` and `add` write, as ordinary pack code (`src/templates.ts`)
```

A command is a module exporting `async (args: string[]) => void` and an entry in `COMMANDS` with its description, its
usage and what it `takes`. An option the entry doesn't name is refused before the module loads: one that is ignored
reads as one that was obeyed.

`src/pack-build/` reads a pack and compiles what no bundler does, for a build and for the harness alike:

- `describePackSource` (`pack/read.ts`) takes what a `pack.ts` exports, once that has run, and answers all that a build
  needs of it: the manifest, the help, the content to compile, the machines, the modules to write. It throws everything
  that keeps the pack from being built, in one error.
- `describeImportedPack` (`pack/describe.ts`) answers a test that imported the pack: the manifest and the content, from the
  definition alone. Every file of a pack's tests begins with it, so nothing there loads a compiler. What is wrong with an
  article of the help, or with a name a script uses from outside itself, is for a build and `apack pack validate` to say.
- `pack/doors.ts` and `pack/frontend.ts` write `src/__generated__/`. A door is a binding over the types of the pack's
  own modules and repeats none of its facts, so a listing of the folders is all it takes to write the backend's.
- `validate-graphs.ts` reads the pack's machines with the compiler and holds them to each other.
- It imports the SDK and the pack format, and nothing else of the host or of the command. A check that needs more of the
  host, that of a settings schema for one, is made by the command (`src/build/pack-definition.ts`).
- It knows no pack's own content by name (`no-pack-content-specifics.tree.spec.ts` of the repository's checks).

## A build

`apack pack build` compiles a pack's sources into its `dist`, all of it or nothing (`src/build/build-pack.ts`). One
build is one process, which does this in order, printing what each stage took:

| Stage | What it does |
|---|---|
| | Takes the pack's build lock (`build-lock.ts`). A second build says whom it waits for; `export` takes the lock too |
| `inputs` | Hashes what the build is made from: the pack's own files, npm's record of the install, and the packages a checkout links (`@apackdev/host/build/pack-receipt`). `tests/`, `drive/` and `CLAUDE.md` files are none of it |
| `codegen` | Writes the typed doors of `src/__generated__/`, which the pack's own modules import. Its folders say all there is in them, so nothing of the pack runs yet (`src/pack-build/pack/doors.ts`) |
| | Ends here when `dist` is already this build: its receipt names these inputs, and no output changed |
| `rules` | The pack's source rules (`pack-rules.ts`) |
| `backend` | esbuild: `runtime/index.cjs`, and each of `build.workers` whole (`be-bundler.ts`). That bundle is run, in this process, and what it exports is the pack (`pack-definition.ts`). The rest of `src/__generated__/` and every later stage are made from it |
| `content` | Compiles rows of the pack's own kinds that it ships as files, and writes them as JSON |
| `documents` | Copies the pages the pack ships, as they are, into `runtime/documents` |
| `definitions` | The types a code editor in the app completes against (`dsl-defs.ts`) |
| `frontend` | Vite and Tailwind: `runtime/fe.js`, its chunks and `runtime/fe.css` (`fe-bundler.ts`) |
| `seal` | Writes what is known of the pack without running it (its manifest and its snapshot), the integrity record and the receipt, and renames the result over `dist` |

- **Nothing is written into `dist` before the end.** The stages write into `.apack/build`, and `replaceDir` puts it in
  place. A build that failed, was killed or crashed leaves the `dist` there was, and the next one clears what it left.
  Nothing listens for a signal in a build, since a module of the pack that never returns would keep the process from
  answering one: Ctrl-C ends it where it is. A build that is done exits, whatever a module left open.
- **The inputs are read again before the seal.** A file that changed during the build fails it by name, and so does a
  file a stage used that no input covers (`untrackedReads`), since no later build would notice a change to it. An edit
  made and exactly undone while a build runs goes unnoticed.
- **One run shows every problem.** After a stage fails the others still run, and the build then ends with all of them.
  Only a `pack.ts` that didn't run ends it at once: nothing is known of that pack.
- **`dist/build-receipt.json` holds three things**: the hash of the inputs, the options, and the revision of the output.
  `staleBuildReason` compares them, for a build deciding there is nothing to do and for whatever needs a current one
  (`export`, `test --prebuilt`, `dev:drive`).
- **A checkout's packages come first.** A pack is compiled against the `@apackdev` packages' `dist`, which a checkout
  builds on demand, so every command that loads one asks for it (`ensureCheckoutPackages`).

`--dev` leaves out the rules, and the frontend bundle of a pack the app's own dev server compiles from source, which is
every pack in a checkout's `packages/`. A stand-in that says so is written in its place. Any other pack keeps its
bundle: the app loads it once `pack dev` has ended. `--dev --frontend` bundles it for the first kind too, for a packaged
app, which has no dev server. `--release` minifies and leaves out source maps. `--codegen` stops after
`src/__generated__/`, and `--force` builds although nothing changed.

The definitions take most of a development build's time, so `--dev` keeps the last ones until something they are made
from changes (`kept-definitions.ts`): a file TypeScript read for them, which files the pack has, what is installed. No
other build keeps them.

`NODE_ENV` is `production` for every build, whatever started it: the Vue compiler and others are published in two halves
and choose by it as they load.

The bundlers leave what the host shares for the host to resolve: `HOST_EXTERNALS` in the backend, and in the frontend
`packExternalsPlugin`, whose bare imports the app's import map answers. So a pack and the app run one Vue, one SDK and
one UI kit, unless `build.bundleUi` puts the kit in the pack. An icon is bundled, from the pack's own set or, where it
has none, from the one its SDK brings. An import of the private host package, of what only the app may load, or, in the
backend, of what only a window has, fails the build.

## The development loop

`apack pack build --watch`, which `npm run dev` starts for the shipped pack, and `apack pack dev` share one watcher
(`startPackBuildWatcher`, `src/build/watch.ts`): each change to what the build reads becomes an `apack pack build --dev`
in a process of its own, and a build that changed what the app takes from it is handed to the app. For a checkout's app
that is everything but the frontend (`backendRevision`): an edit to that reaches the window through the dev server, and
its build delivers nothing. A packaged app's page may load from the app alone, so there every edit is delivered
(`packRevision`).

**A file event is only a hint; the files' content decides.** On macOS every folder watch in a process shares one stream,
which can lose events or deliver them hours late, so each known input file also has a watch of its own, which kqueue
serves (`createFileWatches`). On Linux it is a watch on the file's folder, since Node before 24.22 stops hearing of a
file there once a save replaced it. A pass reads the inputs and compares them with the ones last built, so a late or
repeated event builds nothing, and an edit made while a build ran is found by the pass after it.
`input-subscriptions.ts` is the one place that watches: opening or closing a folder watch can drop another's events, and
it asks for one more pass when it did. `npm run soak:watch` runs the loop for as long as you like and counts the edits
it lost.

`pack dev` builds, serves a checkout's app the frontend with Vite, starts the app unless one runs on that data dir, and
installs the pack. **The dev server is there before the app has the pack**: the app reads its address as the pack starts
in it, and not again until the pack changes. Vite changes a style in the page that is there. For anything else the
window loads its page again (`windowEntryPlugin`, `fe-bundler.ts`), because the Vue of a built app can't put an edited
component in the place of the one it has.

A checkout's app is asked to install each build itself (`installPackInApp`), because an app may load a pack while its
files are replaced. A packaged app takes no such request, so it is stopped, given the build and started again. What a
session holds has one owner (`src/app/dev-hold.ts`), taken before the first build because that is when Ctrl-C arrives.

## The app and the data a command means

- **An app that a pack runs in**: `src/app/pack-host.ts`, the checkout or `.app` that `--host` or `APACK_HOST` names,
  else the checkout the pack's packages are linked to. There is no other default, and the answer is printed. It has to
  satisfy the pack's `hostVersion`.
- **The installed app** (`install`, `upgrade`, `uninstall`, `open`, `doctor`): `--channel`, and production without one.
- **Data** (`db`, `pack install`, `uninstall`, `list`): `--profile <name>`, or for `db` a `--data-dir`. Without one it
  is the channel this CLI came with, and production for one that came with none. A command that changes the database
  wants it named.
- A **profile** is a data dir and nothing else (`src/app/profiles.ts`). `--profile <name>` keeps one, `--fresh` makes
  one for this run. **Live development refuses a production app**, and asks for a profile with any packaged one.
  `--with-secrets` copies the stored keys into a new profile's own vault (`profile-secrets.ts`).
- Changes to installed packs take the data dir's lock (`withPackMutation`), so they need the app closed.

## Commands with something to know

| Command | Where, in `src/` | |
|---|---|---|
| `install`, `upgrade`, `uninstall` | `app/app-command.ts`, `app/installed-app.ts` | The desktop app itself: picks the release, checks its download and who signed it, quits the running app and swaps the bundle. How a release is had is the host's (`@apackdev/host/app-releases`), since the app updates itself by it too. The packaged app carries them |
| `doctor` | `commands/doctor.ts` | The installed app: its bundle, its data dir, whether it runs (`--json`), or its log (`--logs`, `--follow`) |
| `pack init` | `commands/init.ts` | A new pack, whose modules are generated at once in a checkout, where nothing has to be installed; without a name, in a pack's folder, the test setups that pack lacks |
| `pack add` | `commands/add/` | `write.ts` names and writes files, `definition.ts` writes into `pack.ts` and a feature's `feature.ts` and leaves the rest of them as it is. Regenerates `src/__generated__/` after |
| `pack validate` | `commands/validate.ts` | What the pack says of itself, every check that needs no build, and whether `dist` is current; `--contents` lists what each feature has, the pack's scripts and flows, and the items of a current build, each with what is said of it. It runs the pack for that, as a build does, and writes its typed doors. Exit 1 for an error, 2 when a check could not run |
| `pack test` | `commands/test.ts` | The pack's Playwright suite in an app, or with `--contract` its vitest without one |
| `pack export` | `commands/archive.ts` | An installable archive of a complete, current build, its checksum, and `<archive>.integrity.json`, by which an installed copy finds that there is a newer one. A release attaches all three |
| `pack install` | `commands/pack-install.ts` | From a folder, an archive, a URL or a GitHub release. Refuses a pack the app ships: the app replaces those, under Settings → Installed packs |
| `db` | `commands/db/` | The app's database without the app. Writing takes a named data dir; what replaces or empties data lists what it would do until `--force`. `target.ts` says which data dir, and goes through a running app's tool socket for row writes |
| `profiles` | `commands/profiles.ts` | Every data dir on the machine: `new`, `rename`, `rm`, `trim` (the caches Chromium rebuilds) and `stop` |
| `pack drive`, `npm run dev:drive` | `commands/drive.ts`, `app/drive-attach.ts` | A question (`--eval`, `--query`, `--state`) asks the app that is open and prints one JSON object; exit 3 means none is. A script launches its own |

`npm run dev:open` and the root `dev:*` scripts are the repository's, not public commands. They call into `src/commands`
through `scripts/app-dev.mjs`, so a pack's session and the app's own have one implementation.

## What a pack is held to

`pack-rules.ts` holds the source rules as a table, over one parse of each file (`pack-sources.ts`): a build applies
them, `pack validate` reports them, over the source and the tests, and `pack test` applies them to `tests/`. The shipped
pack is held to them by the step `check:default-setup`, which `npm run check` runs too, and the packs in `tests/packs`
by `test:external-pack:contract`. A pack may leave one of the switchable ones out through `checks.allow` in its
`pack.ts`. What a state machine may do is checked with types, in `src/pack-build/`.

A pack names its own modules through `#` imports in its `package.json`, each naming a file that is there, so esbuild,
Vite and Node resolve them without help from here. It compiles against the `@apackdev` packages' `dist` like any pack
outside this repository; one whose compiler lands on a checkout's source is refused (`pack-resolution.ts`), since its
types and its bundles would then come from two places.

## Source and bundle

`bin/apack.mjs` runs the CLI the current project depends on, when that is another one: a global or app-bundled `apack`
builds a pack with the version that pack pins. Then it runs `dist/cli.js` when that is beside it, which is the packaged
app's copy, and otherwise the TypeScript source, with `bin/source-hooks.mjs` resolving the `@apackdev` packages to the
checkout's source. The hooks hold for the CLI's own code in this process; a pack's modules and every child process it
starts for one resolve `dist`.

`npm run packages:build` bundles the CLI (`scripts/bundle-package.ts` at the root) into `dist/package/`, with the SDK,
the private host package and EARS inlined, so `src/` may import `@apackdev/host`. What `templates/` holds is pack code
and may not.

What the bundle leaves out, it finds in the packaged app at the top of the app's `node_modules`, where electron-builder
puts the version that most of what it ships asks for. When that could be another version than the one here, the root
`package.json` names ours in its `dependencies`, as it does `esbuild`, of which Vite and tsx bring a newer one.
Packaging fails when the bundle would find a version it was not built with (`build/prod/verify-node-modules.mjs`). Of
our own packages the app has this bundle, and the SDK's manifest, which says its version to the command and the backend.

## Tests

Three suites, and a spec's file name says which it is in:

| `npm run` … `-w @apackdev/tools` | Runs |
|---|---|
| `test` | `*.spec.ts`: what starts nothing |
| `test:integration` | `*.integration.spec.ts`: a compiler, a whole build, a live watcher |
| `test:shipped` | `*.shipped.spec.ts`: what reads the pack the app ships, so only these wait for its build and run again when it changes. `spec-placement.tree.spec.ts` of the repository's checks holds that no other spec names it |

- `tests/build/pack-build.integration.spec.ts` holds the build as a whole: what is in `dist`, one build at a time, an
  edit during a build, a killed build. `watcher.spec.ts` and `watch.integration.spec.ts` hold the loop.
- `tests/_support/pack-builds.ts` runs the CLI over a pack in a temporary folder; `held-build.ts` stops a build midway;
  `run-command.ts` bounds a command by its progress rather than the clock. `tests/testing/` is about `src/testing/`, the
  harness in a pack as an author has it among it.
- **A spec that runs the real watcher sets `APACK_USER_DATA_DIR` to a folder of its own**, or it finds the development
  data of whoever runs it and reloads their app.

`npm run test:external-pack` drives the whole toolchain over the packs in `tests/packs`, and
`npm run test:linux -- <command>` runs any of this on Linux.
