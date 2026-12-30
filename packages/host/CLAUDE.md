# @apackdev/host

The app without its process and without its pages: what runs the packs in the backend, which `packages/server` starts,
and what a window holds, which `packages/renderer` draws. The command line and the tests run the same code with neither.
It is private and has no build of its own: every export is source, compiled into whatever uses it. No pack imports it.
Folders are given from `packages/host`, and modules from its `src/`.

## What is here

| Where | What |
|---|---|
| `src/features/` | The app's own features, laid out as a pack's and registered as the pack `host` (`registration.ts`): `application` (the shell), `packs`, `settings`, `secrets`, `developer`. `help` is one view and has no folder |
| `src/packs/` | Which packs there are: on disk (`discovery.ts`, `layout.ts`), what they declare (`catalog.ts`), which of them run (`registry.ts`); installing and updating them |
| `src/packs/runtime/` | Running them: loading, starting, replacing and ending a pack while the app goes on |
| `src/bus/`, `src/views/` | What the features are told and asked, one thing at a time; the views that windows follow |
| `src/services/` | What the app does for a pack, a file for each service. `index.ts` puts them together, and is the only place that makes a `HostRuntime` |
| `src/secrets/`, `src/broker/` | The keys; the app's end of the terminal broker, which `services/terminal.ts` alone uses |
| `src/database/`, `src/app-state/`, `src/migrations/`, `src/backup/` | The data: opening it, in the app or beside it; what the app keeps about itself; [migrations](src/migrations/CLAUDE.md); backups |
| `src/transport/` | The socket for tools on this machine, and what every client of the backend has in common |
| `src/app-releases/` | The app as it is published, and as it lies on a Mac: which release a channel installs, its download with its checksum and its signature, and the place of the installed app. The app updates itself by it, and so does the command line |
| `src/fe/` | What a window has that is no feature's: the frontends it loaded, what the packs declare, the settings as it holds them, and the ports the renderer fills |
| `src/build/` | What a build or a tool has to know of this app: which packages it shares with packs, and whether packages and packs are built |
| `src/testing/` | A registry of packs and a served app, for the specs of other packages |
| `src/*.ts` | Writing a file that survives a crash or is private, holding a lock, asking whether a process still runs, keeping a log from filling the disk |

## Rules

- **It runs without a server.** It imports no server framework, no `virtual:*` module and nothing of `packages/server`;
  its frontend half imports neither `vue` nor the renderer, and touches no `window`. What differs between the app, a
  tool and a test is handed in. `tests/boundaries.spec.ts` holds these.
- **Of this repository's packages it imports the SDK and the [pack format](../pack-format/CLAUDE.md)**, and its own
  modules by their relative path. Any other package it takes goes into the server's bundle, or, where it can't, into the
  server's manifest as well ([the bundle](../server/CLAUDE.md#the-bundle)).
- `packs/index.ts`, which the command line imports, and the bus never reach `packs/runtime/`: neither may load the code
  that runs packs. The same spec holds this.
- **A folder is named for what is in it, never for a layer**: no `core/`, `shared/`, `lib/` or `utils/`, at any depth.
- **What a service promises stands in the SDK, and what it does stands here**, never in the server. A new one is its
  contract in `HostServices` (`@apackdev/sdk/services`), a file here and its line in `createHostRuntime`; the compiler
  and the same spec name what is missing. What only the host has is never handed to a pack.
- **Nothing works out a path while it is imported**, because which app this is isn't known until the program has said
  so. Ask at the call.
- **A feature reaches no other feature's `fe/`.** What it has for a window is named in `src/fe/index.ts`, and a port
  that two of them need stands in `src/fe/`.
- **`src/build/` takes what has to know this app.** A helper any repository could use stays beside its caller.

A feature here has what it is asked as types in `<feature>/asks.ts`, which both halves read, the commands that answer
them in `<feature>/be/commands.ts` (`CommandsFor<Asks>`), and its views. What it keeps outside the database is a
`hostView(read, onChange)`, whose change a window has before the ask that made it is answered. Only `application` runs a
machine in the backend.

## On disk

Everything of the app's is in `appDir`, the folder `apack` in Electron's `userDataDir`. What is known of the packs
stands beside the databases and not in them, since the installer, the command line and the start itself read it while
none is open.

| | |
|---|---|
| `ears-db/`, `run-history/`, `media/` | The data, the runs of the last 30 days, and the files that belong to the data |
| `drafts/` | What was typed in a window and isn't saved, a file for each thing it was typed in. The main process keeps them, a reset deletes them, and no backup has them |
| `restore/` | While a backup is restored: what goes in place, what was there, and `record.json`, which says what is being replaced. **While that is there, the data is half the backup's** |
| `packs/<id>/` | Exactly the files of an installed pack. **This is what says that a pack is installed** |
| `installed-packs.json` | What the folder can't say: whether the person turned it off, where it came from, what the last update check found. A missing file is an empty one; a broken one is never written over |
| `pack-data/<id>/` | What a pack keeps in files of its own |
| `secrets.json` | The keys, encrypted. No backup has them |
| `host.json` | The version that last started here and the pack format it reads, so that `apack pack install` can check a pack while no app runs |
| `api-runtime.json`, `app.lock` | That an app runs, and where its socket is |
| `db-write.lock` | That a tool is changing the data |
| `pack-dev-servers/<id>.json` | That `apack pack dev` serves this pack's frontend: never that anything on disk is current. Don't use it to skip a build |

The `AppState` row says whether the person was welcomed, which versions the data has seen, which tabs show and what the
person uses most in the palette. The host alone reads and writes it (`src/app-state/`), and resetting the settings
leaves it.

## Packs

**One path loads every pack, the shipped one too, and nothing asks where a pack came from.** What the app ships is
installed into `packs/` at the start (`installShippedPacks`) and loaded from there. In what order the packs are started
is `packs/runtime/start.ts`, which a start and a reset share.

**Registered.** A program makes one registry (`createPackRegistry()`), and no module keeps anything of one. A pack's
facts are read from its manifest, and its code is bound to them by name (`packs/bind.ts`): where one has a name the
other hasn't, the pack doesn't run. A pack that can't be loaded has the reason recorded, which Settings → Installed packs
shows, and the others load.

**A name that packs share is one pack's** (`packs/claims.ts`): of an entity, a relation, a short code, a service, a
flow event, an artifact, a message block, a reference, a designation, a script language, an extension of the editor or
the app, and of what a surface opens. The manifests are asked, before any code of the pack runs or it takes
the place of a build that works. Of two that are there as the app starts, the one that comes with the app keeps the
name, else the first by id. One that is turned off claims nothing.

**Installed.** A pack is copied aside, checked against its own list of files and their checksums, and put in place as it
is. One check lets a build in, whichever way it comes (`assertFits`, `packs/catalog.ts`): its names are free, and its
settings take what the person chose before.

- **Versions are never substituted**: the manifest has to agree with the build.
- An archive that holds a link, a device or a path that leads out of it is refused before anything of it is written, and so
  is a GitHub release without a checksum beside its archive, or with two archives. What an archive, a release and a build
  have to be is said [once for everybody who reads one](../pack-format/CLAUDE.md).
- **A copy the person installed is never replaced by the app's**, even with identical bytes: what the app may refresh is
  the row's `updatesWith: 'app'`. Nor does an ordinary install take the place of a pack the app ships: that is asked for
  by `replace`. A shipped pack that was removed stays away until it is restored.
- Placing or removing one is written down first (`packs/staging.ts`), so a start after a crash puts back what the person
  was last told. A record that can't be read blocks that pack alone, and one from another machine is left alone.
- Updates are looked for when the person asks, and a prerelease is offered in Beta alone.
- **A link never installs**: any web page can open one, so the window shows what it names, and a person says yes to
  exactly that (`packages/renderer/src/runtime/install-link.ts`).

**Changed while the app runs.** The new code is loaded and accepted while the old still runs, so a refusal changes
nothing; then the old one's systems and `onShutdown` are told to end, and the new one starts.

- What a pack writes as it starts is one unit (`initializePack`): its `onInit`, the
  [migrations](src/migrations/CLAUDE.md) of its own line and its content. When one throws, nothing of it is kept, the
  pack doesn't run, and the reason is recorded. A reload goes on with the new code all the same, unless a migration
  still waits: then the rows aren't in the form that this code reads.
- At a start of the app, after a reset and after a restore each pack's `onInit` is a unit of its own. One that throws
  stops that pack alone. What it wrote stays when a migration of the pack fails after it, because others have written
  since.
- `PACK_CHANGED` is never sent between unregistering a pack and registering it again, so whoever hears it can read what
  the pack has.
- One operation at a time holds a pack, and replacing the app's data holds them all (`packs/operation-claims.ts`).
- A system's cleanup or `onShutdown` that can't end at once returns a promise. The app waits for both before it closes
  the databases or replaces what is in them, as long as the process does any work (`packs/runtime/stop.ts`). A reload
  waits for neither.

## What the features are told

The bus (`bus/bus.ts`) handles one thing at a time in the order it came, and keeps that line itself, since a command is
no step of a machine: what a command tells goes out once its unit is committed, and arrives before its answer
(`tests/bus/asks.spec.ts`).

- **Nothing that began on the old data writes in the new.** Before all of the data is replaced the bus ends what the packs
  are doing (`endWork`): it tells every system `DATA_REPLACING`, waits for the cleanups that begins, and stops the
  commands that still run. Code can't be made to stop, so what it was part of is known (`Work`, `bus/bus.ts`): what was
  ended has each of its writes refused from then on, its asks answered `abandoned` and its events dropped. Until
  `DATA_REPLACED`, which comes in any case, whatever is asked of a pack is refused. The app's own features go on, since a
  restore is a command of one.
- What a pack started and nothing ended goes on and may write: a listener that a terminal's shell calls, for one, since
  open terminals outlast a restore. A system that runs something of its own ends it in the cleanup of a state.
- **What the app does by itself is part of no pack's work.** A timer or a queue runs on as part of whatever set it off, and
  that may be a flow's write: the flow is ended, and the app's own work would be refused with it. So the host runs such work
  `apart` (`createHostRuntime`): the catch-up of projections, and starting over after a tool.
- Once `apack db reset` has replaced the data, no unit can be opened until the app takes that over. The systems have to end
  before, so a step and a command only read then, and what they write is refused (`transactOrRead`).
- `PACK_CHANGED`, `DATA_REPLACED` and `DATA_CHANGED_ELSEWHERE` (a tool wrote beside the running app) are told to every
  system. Once a window has connected, each is asked to publish after it (`SEND_STATE`), so a system handles one of the
  three only for what publishing can't put right.
- A pack with a frontend hears that a window is there once that window has loaded it (`clientReady`).
- One watch of the data runs for each distinct view that is followed, however many windows follow it, and starts again
  when a pack's registration changes. A feature's `attention` and `underWay` are read again as its machine changes too,
  which is why the views are handed the systems (`createViewHost`).
- **A client's event is logged by its type, target and sender, never its payload** (`bus/client-events.ts`): a
  terminal's input is a keystroke, so it would write every password typed at a `sudo` or `ssh` prompt into the log.
  `tests/bus/client-events.spec.ts` looks for one.

## The shell

`features/application/fe/` is the frame every surface runs in: one per window, over the ports it is given (`types.ts`),
so a test runs it on fakes. `machine.ts` says where it is, and each concern's handlers are a module of their own.

- Half a minute without a connection shows the page that says so, and the shell goes on waiting: a clock can't say that
  the backend will not answer.
- A surface asked for while its pack still loads waits. Once loading has settled without it, the person is told.
- With no pack running, the window opens Settings at the packs, for a new person too: the page says why none runs.
- The latest request for what is open wins: one that still waited no longer opens anything. What the shell selects by
  itself is no request.
- After a reconnect every frontend is loaded again and its components are mounted again, which is why what a person is
  writing is kept in a draft.
- **What has the focus hears a key first** (`keys.ts`). What it leaves runs a command of the surface that has the focus,
  else of the one that is open, else one that works `everywhere`, and under a dialog only that. A press that a command
  took is `preventDefault`ed while it is handled and any other is left alone, since what listens after may have a use
  for it: a popout closes on ⌘W that way.
- What is chosen in the palette is done once its dialog is off the screen (`PALETTE_CLOSED`): it gives the focus back as
  it goes, and would take it from where the choice led.
- **Going to what needs the person settles nothing** (`attention.ts`). An item stays until its feature lists it no more,
  and what a feature listed stays while it can't say, with the reason beside the list.
- `[pack-loader] Failed to load FE entry pack://<id>/…` (`features/packs/fe/frontends.ts`) is read by the end-to-end
  fixture: don't reword it.

## Settings

- The row holds what the person chose and nothing else, so a new default reaches everyone who chose nothing.
- Every write, whoever makes it, goes through one function that checks the whole document that would result
  (`store.write()`), and is refused with the reasons.
- A stored value the schema refuses stays refused, and the person is offered a reset of it: there is no implicit
  grandfathering or conversion.
- A window's change is of the value it showed. One that has changed since is refused, not overwritten.
- The app's own are written as a pack writes its settings, in the SDK (`packages/sdk/src/define/app-settings.ts`), since
  packs and windows read them.

## Secrets and models

- A key's value is encrypted, with a data key in the system's keychain; in a file only in tests, in the copy that a tour
  runs in, where `APACK_SECRETS_VAULT=file` says so outside production, or after the person agreed to it. Listing,
  choosing, renaming and deleting never load a value, and nothing ever answers one.
- Every value the store has touched is masked in every log (`secrets/redaction.ts`), and no pack can say what counts as
  one.
- A pack names a secret of its own and never its owner: the id it is kept under is the pack's, which its generated door
  gives (`ownSecrets`).
- A model call is given its key and its address, so no environment variable can redirect it. The `baseUrls` option
  exists only for tests.

## The data, in the app and beside it

- **The host never imports `elmdb`**: `@elmdb/ears/database` opens a database for it (`database/open.ts`). It keeps the
  engine over one, whose `admin` can empty it, replace it and change its schema. Packs get the SDK's functions, and no
  service, event or view hands them the engine.
- **The database is held to the definitions of the packs that run** (`holdToRules`, `database/schema.ts`), again each time
  one is registered, and before its code runs. What a pack that is gone had stays, its rows found as before. A field that
  became another kind is refused while a row has anything in it.
- Two databases are open: the data and the run history, whose runs stay when the step that caused them is undone. elmdb
  takes no write to one while the thread is in a unit of the other, and **the history refuses it by name**
  (`WriteInsideUnitError`): what is recorded because of a write to the data waits for that to commit (`afterCommit`).
- **One function says what a backup is** (`readBackup`, `backup/index.ts`): the page that offers a restore, the restore, `apack
  db import` and `apack db backup verify` all ask it. It opens the files, so `metadata.json` alone convinces nobody. A backup
  that lost its run history or its media can be restored without them, and one of a newer apack without what this one has
  no store for, once the person has said so. Only `verify` refuses both.
- A backup is checked whole before anything of the person's is touched, and the old data stays until the new is
  accepted. Half a backup is never taken for one: `metadata.json` is written last. A restore works on a copy, so it leaves
  the backup as it is, and touches nothing of the app's that the backup hasn't.
- **A restore that is cut short is undone before anything is opened to write** (`backup/interrupted.ts`): by the app as it
  starts, and by a tool that takes `db-write.lock`. What it replaces is written down first, and the removal of that record
  is the moment the restore counts. A tool that only reads says that the data is half restored, and `apack db backup` makes
  no backup of it. Whatever else opens the data to write calls `undoInterruptedRestore` first.
  `tests/backup/interrupted.spec.ts` ends a real process after every step.
- A tool may read beside a running app. One that writes takes `db-write.lock`, and an app that starts meanwhile refuses
  to. Whether an app runs is `findRunningApp`'s to say (`database/running.ts`, with why it isn't Chromium's lock).
- There are two questions about a process id, and a function for each (`process-liveness.ts`): may I take this lock
  (`lockIsHeld`, in doubt it is held), and is this record still good (`recordIsStale`, in doubt it isn't).
- A query typed on the Developer page is stopped after ten seconds, because the backend does nothing else meanwhile. A
  transaction never is: stopped half way, it would leave its unit open.

## What packs share with the app

One process has one SDK, so a pack's backend gets the app's copy through a bridge (`packs/runtime/bridge.ts`), and its
frontend through the page's import map. Each list is in `build/shared-deps.ts`, once, and lint refuses a second one of
what is loaded once (`apack/shared-packages`):

| | |
|---|---|
| `SHARED_INSTANCE_PACKAGES` | What a process loads once. After one of their exports changed: `npm run sdk-modules:update -w @apackdev/host` |
| `SHARED_DEPS` | What the app has for packs besides: Vue, the editors' libraries, whatever two copies of would break or only double. `SHARED_BACKEND_DEPS` are those of them that a backend may import. A library of parts, such as icons, a pack bundles itself |
| `SDK_FE_MODULES` | What a pack's frontend may import of the SDK. A new module goes in here |
| `APP_ONLY_EXPORTS` | What the bridge refuses, with the reason it gives |

The app and the tools run our packages from source, a pack always from `dist`. `npm run packages:ensure` brings `dist`
up to date, and the commands that need it run that first. A Node program that loads our source starts through
`node scripts/with-source.mjs`; the server and the command line stop with that advice when they are started without it
(`assertSourceResolution`). A package's own `scripts/` import that package's `src/` and what it depends on, never the
repository's `scripts/`, so that `npm run spec` finds the specs of what they use.

`npm run typecheck:host` checks the types, and `npm run spec -- packages/host/src/<file>` runs the specs a file reaches.
