# Pack runtime (`@apackdev/host/packs/runtime`)

What has the installed packs run: loading their code with the SDK bridged to it, starting and stopping them, reloading one that was rebuilt, and applying their content. Every function takes the registry it works on (`PackRegistry`, `../registry.ts`). The app's start calls it, and the host's feature `packs` (`features/packs/be/`), which is what anyone asks for all of this. Which packs there are, what they say of themselves, their installation and their layout are one level up, in `@apackdev/host/packs` ([the host's guide](../../../CLAUDE.md), Packs). That barrel, which the CLI imports, never imports this folder, and neither does `@apackdev/host/bus` (`tests/boundaries.spec.ts`).

What only the server has, this reaches through the SDK's bound runtime: logging through `createLogger` (`@apackdev/sdk/logger`) and the app version through `getAppVersion()` (`@apackdev/sdk/env`). Unbound (the CLI), loggers write to the console. Modules here import each other and the rest of host by relative `.ts` path.

## Architecture

### Install locations

All paths come from `resolveAppEnvironment()` (`@apackdev/sdk/env`), under `userDataDir`:

| Path | Contents |
|------|----------|
| `packs/<id>/` | Every installed pack, the ones the app ships included, in the pack layout (`apack.json`, `snapshot.json`, `integrity.json`, `runtime/{index.cjs,fe.js,fe.css,content/,documents/,workers/}`; see `apack-host/src/packs/layout.ts`) |
| `installed-packs.json` | Install state and `enabled` flag, for the packs that have a row |

Hidden `.<id>.installing-*` directories hold candidates, `.<id>.previous-*` retain uncommitted incumbents, and `.<id>.retired-*` await cleanup after acceptance; `.<id>.placing.json` is the journal of a placement in progress. Before discovery, `prepareHostDataDirs` rolls back every placement whose journal outlived its writer — the pack's row, then its directory — and removes stale candidate/retired directories. Unresolved recovery blocks that pack from loading (see the host guide's Staging recovery).

### The packs the app ships

They use the same installed layout and loader as other packs. `installShippedPacks` requires the target
profile's installation record file and runs before installed-pack discovery.

- `readAppPackSources` reads each one's build and runs none, and takes neither of two with one id.
- New defaults are app-managed. User-owned copies remain untouched; deliberately removed defaults stay
  absent through `suppressAppInstall`. One that is switched off keeps its files, and the app still knows what it says of itself.
- App-owned refresh compares the recorded `shippedRevision` with the current source's published-file
  identity. Unchanged sources do not repair edited installed files; a pack with one doesn't load, and says why.
- Plain live install refuses advertised default ids even when disabled, absent or failed. Explicit replace
  chooses user ownership; restore selects verified app bytes, enables the pack and resumes app ownership.
  All installed packs can be disabled or removed. The pack `host` is part of the program.
- Filesystem/runtime refusal preserves the incumbent; post-acceptance initialization failures retain accepted
  files and report unavailable runtime. A failed start's `onInit`, migrations and content apply are rolled back
  as one unit (`initializePack`); what acceptance callbacks did besides is not.

### Loading

`loadAppPacks(registry)` (`loader.ts`) is one path for every pack, packaged and from source alike: the API's bundle carries no pack's backend.

1. `registry.refreshCatalog(packsDir)` takes what is in the packs folder into the catalog, which reads each build whole and holds every file to its receipt. The records of packs whose folders are gone are forgotten (`forgetPacksExcept`).
2. Each pack that is on is loaded, in the catalog's order: those the app ships first, then by id (`loadSingleExternalPack`). It is held to what is there (`catalog.assertFits`: its names, its settings) and to its `hostVersion`, all of it before any of its code runs. Then `runtime/index.cjs` is required through `withHostResolution()`, out of Node's module cache first: what runs is what is installed now, in modules bound to the app that loaded them. Its default export is what the pack's `pack.ts` defines, which `bindPack` binds to the manifest. A build made with another major version of the SDK is warned about.
3. `registerExternalPacks(registry, packs)` registers each, and answers those that were.

A pack that can't be read, loaded or registered has why as its **load problem** in the registry, which Settings shows under it, and the rest go on.

## Modules

In this folder (all exported from `index.ts`):

| File | Purpose |
|------|---------|
| `loader.ts` | Loading a pack's code and binding it to its manifest, `registerExternalPacks`, `clearPackRequireCache` |
| `bridge.ts` | The SDK bridge map (`SDK_BRIDGE`: `sdk-modules.ts`), `withHostResolution()`, `getBridgedSdkSpecifiers()` |
|  `sdk-modules.ts` | Generated (`npm run sdk-modules:update -w @apackdev/host`, from `../../build/render-sdk-modules.ts`): a static import of every export of the `SHARED_INSTANCE_PACKAGES` (`@apackdev/sdk`, EARS among them as `@apackdev/sdk/ears`) pack runtime code can require, so the app bundle carries them |
| `lifecycle.ts` | `activatePack()` and `teardownPack()` for install, uninstall, enable/disable and update at runtime |
| `reload.ts` | `reloadPackById()`, what `devReload` of `host/packs` runs: the caller names a pack, and the registry says which directory it was loaded from |
| `dev-install.ts` | `installDevPack()`, what `devInstall` of `host/packs` runs: copies the build in a pack's source directory into `packs/<id>/` as the user's own copy and starts it, under the registry's claim on the pack id |
| `placement.ts` | `beginPlacement()`: the running app's part in putting a build where its pack runs from. The build is accepted while the one it replaces is still there, and started once its files are in place |
| `features/packs/be/commands.ts` | What asks for all of this (`features/packs/asks.ts`). Each operation on a pack is a command, which runs outside any step and claims its pack in the registry until it has ended (`claimPackOperation`: an install the slug and then the id it resolves to, the rest the pack id), so no two on one pack interleave; two toggles of one pack wait for each other. A reset or backup import claims every pack at once (`claimAllPackOperations`), so it neither starts under a pack operation nor admits one while it runs. Whoever asked is answered how it went, or refused: `busy` while the pack is claimed, `forbidden` for a development request to a production app, `refused` with what stopped it. Everyone else sees what changed in the views `list` and `catalog` (`features/packs/be/views.ts`), read again however the operation ended. `checkForUpdates`, `refresh` and what is decided about a pack's content are asked here too |
| `activation-outcome.ts` | `activationProblem()`: why a just-installed or updated pack isn't working (failed to load, with the load problem the registry recorded, or the content error recorded on its installed-packs entry) |
| `start.ts`, `stop.ts` | `startPacks()`, what a start of the app and an app reset do once the packs are registered; `shutDownPacks()`, each pack's `onShutdown` at once, and `untilEnded()`, how long what is ending is waited for |
| `apply.ts` | `contentRevision` (every file under the pack's `runtime/content`, by name and bytes, media included — **content only**: a file time in it would make a `touch` re-apply, and every `apack pack dev` backend rebuild re-import, that loop reinstalling. Asking for a pack's data back is `importContent`; a reinstall of a pack whose data failed still reports it, because the installation row keeps the `lastError` only the applier may clear), and `applyPacks` — **one function for every pack**, whoever ships it. A pack is applied when its content isn't what was last applied of it. Every key its manifest has (`content`) goes to the applier of that key (`contentAppliers`, `@apackdev/sdk/content`); what an apply leaves alone it decides from the merge, never from a list of keys. Each pack's hash is recorded as its `AppliedContent.revision` (`appliedContent`, `@apackdev/host/app-state`), which it keeps while it is switched off. **An apply with errors has failed**: they are the installed-packs entry's `lastError`, and `failed` is recorded beside the revision, which is what still says so where that entry couldn't be written. The same content isn't applied again, since it would fail the same way; a new version of it is. **This is where the applied content is read and written**: the record of what the last apply wrote per item goes in, and what this one wrote, removed and flagged comes back out (`ApplyRecord`, `@apackdev/sdk/utils`). It is what makes an entity the user destroyed known to be theirs — the apply wrote its key and there is nothing behind it now — and what keeps the user's edit to one field of an item from freezing the rest of it. A pack whose content no longer declares an item has that item removed, unless the user has edited it, in which case it is kept and named. The revision is recorded whether or not the run succeeded, because what it wrote is written either way; a user-requested import (`importContent`) carries a write-only record, so it records what it wrote and reads nothing. What it leaves outstanding it records as an **offer** on the item's entry and logs, one line per kind, with the parts in the log event's meta — only for an entry whose `onUserEdit` is `offer`, since under `theirs` the edit is the user's writing and nothing asks them about it. Settings draws them (`InstalledPackSummary.contentOffers`) and the three resolutions are what `host/packs` is asked: `restoreContentItem`, `dismissContentOffer` and `deleteContentItem` |

In `packages/apack-host/src/packs/` (`@apackdev/host/packs`):

| File | Purpose |
|------|---------|
| `discovery.ts` | `readInstalledPackBuilds`, `discoverPacks`, `installedPacks` |
| `catalog.ts`, `claims.ts` | `createPackCatalog()`: every pack there is with what it says of itself, and `assertFits()`; the names that are one pack's among all |
| `bind.ts`, `registry.ts` | `bindPack()`: a pack's code, bound to its manifest. `createPackRegistry()`: the packs that run, as an instance, and every lookup in them |
| `installed.ts` | `installed-packs.json` CRUD |
| `module-bridge.ts` | `withModuleBridge()` |
| `layout.ts` | Pack layout, stage/verify, archives, `packFileHashes` |
| `installer.ts` | Install from a directory, archive, URL or GitHub release (stage, verify, place); `installShippedPacks`; uninstall |
| `staging.ts` | `placePack` / `removePack` (journaled, synced placement), `recoverStagingDirs`, `prepareHostDataDirs` |
| `updater.ts`, `github.ts` | Update checks against GitHub releases |
| `host-info.ts` | Records the app version in the data dir for `apack pack install` |

The `catalog` view of `host/packs` shows each window the packs that run (`running`, from `getLoadedPackEntries()`) beside what the installed ones declare.

## Boot sequence (in the API's `runtime/index.ts`)

```
0. startApp()                      — (runtime/index.ts) runs every step here
   captureConsole()                — console calls become log events, each printed once
   assertNoDatabaseWriter()        — refuse while a tool replaces the database
   createPackRegistry()            — the app's registered packs, none yet
   openDatabaseStore(), openRunHistory() — the app's elmdb database, with the packs' schema, and the run history's,
                                     each with its engine (@apackdev/host/database)
   bindHost(createHostRuntime())   — binds the host services, the engine and the registry for the SDK's lookups; every
                                     step below works on it
   createAppBus(), createViewHost() — the bus, which runs nothing until step 10, and the views windows follow, which
                                     read its systems too
1. prepareHostDataDirs()           — record host version; recover staging in packs/
2. forwardSecretsChanges()         — the systems that take it hear of API key changes (@apackdev/host/secrets)
3. installShippedPacks()           — install absent shipped ids unless deliberately removed; refresh only
                                     app-owned copies when the shipped source revision changes
4. refreshCatalog()                — read what the installed packs say of themselves and check the stored settings against
                                     it; settings they refuse start the host alone, for the user to reset
   registerPack(hostPack(...))     — the app's own features as the pack `host`
5. loadAppPacks()                  — load and register each installed pack that is on, the shipped ones first
6. onStop('the packs')             — each pack's onShutdown, for the app's stop
7. logger.info(bootReading())      — the database's size on disk and the heap: the engine reads the store, so neither grows with the other
8. startPacks(registry, stopPack)  — start.ts; services.appData.reset() runs it too, after the shutdown hooks:
   onInit hooks                    — each pack's, a unit of its own; a pack whose onInit throws is
                                     stopped here (teardownPack), with why as its load problem, and the rest go on
   runAppMigrations()              — every pack's migrations of the `app` line, against the app version (@apackdev/host/migrations); if one fails, nothing below runs
   runPackMigrations()             — those of the `pack` line, each against its pack's version; a pack of which one fails
                                     is stopped here in the same way
   applyPacks()                    — each pack's compiled content, unless it is what was last applied
9. runtime.catchUpProjections()    — the rows that features derive from others, up to what changed since they were last read
10. bus.start()                    — starts every registered system; tellFeaturesTheirSettings() from then on
```

What a step opens, binds or starts says there how it stops, and stopping the app goes back through them. The systems and then each pack's `onShutdown` are told to at once; the app waits for those that are still at something; then it closes what they ran on, the last started first: the views, the binding, the databases, the console. A start that fails goes back through what it had started without the wait, and throws why.

**A system or a pack that can't end at once returns a promise of its end**: the cleanup a `setup` returns, or `onShutdown`. It is waited for before the data goes: `App.stop()` waits for the systems and the packs together before it closes the databases, and an app reset for each `onShutdown` before it empties them (the systems run on, and hear `DATA_REPLACED`). The bus keeps what a cleanup returned, whichever state of a system it is of (`bus/cleanups.ts`), and the wait (`untilEnded`, `stop.ts`) lasts for as long as the process does any work, so one that is stuck costs three seconds and is said in the logs. Nothing else is waited for: not what a state gives `onExit(...)`, nor a `run` or a command that goes on after its signal aborted. What such work still reports goes nowhere and what it still writes is refused, since a stopped app stays bound, with its databases closed, until another takes its place (`bindHost`). Stopping a pack whose data stays (a reload, an update, turning it off) calls the same cleanups and the same `onShutdown` and waits for none.

The engine reads the store from the moment it opens, so there is no load step to order packs before: an entity type is checked when a write or a query by type names it, which is after every pack has registered.

## What a pack's code is

A pack's `runtime/index.cjs` is its `pack.ts`, bundled with the backend modules it imports: its default export is what
`definePack` answers. The build describes the manifest from that same value (`describePack`, `@apackdev/sdk/framework`), so a
runtime and a manifest of one build have the same names. `bindPack(manifest, pack)` (`../bind.ts`) makes the `PackRegistration`
that is registered: the manifest's facts (EARS names and rules, scripts, flow events) and the definition's code (commands, views,
systems, services, projections, content writers, steps, migrations, `onInit`, `onShutdown`), and throws where one has a name the
other hasn't. What two packs can't both have is asked before, of the manifests alone (`../claims.ts`, the host's guide).

## Host resolution for pack runtime code

`withHostResolution(fn)` in `bridge.ts` calls `withModuleBridge()` (`../module-bridge.ts`) with:
- `SDK_BRIDGE` — the loader's own instances (in the app, the API bundle's, which inlines `@apackdev/sdk`, `@elmdb/ears` and `@apackdev/host`) of the shared-instance packages' subpaths (`sdk-modules.ts`, built from each package's exports map minus `APP_UNBRIDGED`). They go into the require cache (under a bridge key and the real resolved path) and `Module._resolveFilename` resolves those specifiers to them, so pack code shares the bundle's bound app (its registered packs and EARS engine) instead of loading a separate SDK copy. Pack code never requires `@apackdev/host`, so no host module is bridged.
- `hostPackages` — every package a pack's bundle leaves external (`SHARED_BACKEND_DEPS`, `HOST_RESOLVED_BINARIES`), with every subpath they export, since a bundled dependency may require `zod/v4` — resolved from `import.meta.url` (the API's `dist/server.js` in the app), since an installed pack has no `node_modules`.
- `bridgedPackages: SHARED_INSTANCE_PACKAGES` — a pack requiring a shared-instance module the map lacks fails with "isn't provided by this apack: rebuild the pack".
- `appOnly: APP_ONLY_EXPORTS` — a pack requiring `@elmdb/ears/database` fails saying only the app loads it (`apack pack build` already rejects the import).

The resolver patch is restored in a `finally`; the bridged cache entries stay, so lazy requires get them too. `tests/packs/runtime/sdk-bridge-drift.spec.ts` guards the list via `getBridgedSdkSpecifiers()` and fails when  `sdk-modules.ts` is stale.

## Runtime lifecycle

### Activate and teardown (`lifecycle.ts`)

`activatePack(registry, packId, bus)` reads the packs folder again, loads and registers the pack in it, and starts it as a boot does: `onInit`, its migrations and its content (hash-checked, so enabling a pack whose content didn't change imports nothing), then sends the bus `PACK_CHANGED`, then `ACTIVATE_PACK` with the `<packId>/<featureId>` system ids. It returns `false` when reading, loading, registration or initialization fails, with why recorded as its load problem. Initialization (`initializePack`: `onInit`, migrations and apply in one unit, nested in the caller's step) leaves none of its rows when it throws, as a migration that fails makes it do; the failure is handled outside the unit, which is what lets the unit see it, and the pack is unregistered. A failed applier is caught and recorded as at boot, not thrown: whoever asked for the pack is refused with it (`activationProblem()`).

`teardownPack(registry, packId, bus, problem?)` sends `TEARDOWN_PACK` for the pack's systems. The bus stops them, and once what they said as they stopped has been handled, its completion callback calls the pack's `onShutdown`, clears the load problem (or records `problem`, for a pack that can't go on as it is), unregisters it, clears the require cache and sends `PACK_CHANGED` to the surviving systems. A pack without running systems completes without waiting. It returns a promise that settles once that callback has run, and the command keeps its claim on the pack until then, so a reinstallation waits for the deregistration. The pinned State runtime may still have asynchronous exit handlers running at that point. Exclusive resources require separate confirmation of release before reuse.

`acceptInstalledPack` runs inside the installer's synchronous acceptance callback: it loads the build that is in place now, and registers it. One that takes another's place is registered with `replacePack`, and the systems of the other are stopped there and then (`replacePackRuntime`), before anything of the new build touches the pack's rows. A refusal clears its modules and lets the installer put the old files back; what ran runs on. The starter it returns is called once the files are in place for good: the old `onShutdown`, the catalog read again, `initializePack`, then `RELOAD_PACK` for the old and new systems together, which starts those there are now, and `PACK_CHANGED`. When the initialization fails the pack is unregistered and has it as its load problem; the files stay, and what it wrote is rolled back (`tests/packs/runtime/start-atomicity.spec.ts`). An update of a pack that is off replaces its files and what is known of it, and starts nothing. An install holds its source while it downloads and the pack's id from before the files are placed; an update holds the id throughout.

### Reload (`reload.ts`)

`apack pack build --watch` asks for `devReload { packId }` over the tool socket after each build, and `reloadPackById(registry, packId, bus)` runs the pack's installed build again:
0. A pack the app ships is copied from its source first, when the app still updates it and its source has changed (`installShippedPacks` with `only: packId`). A user's own version and a deliberate removal are left alone. What was copied is accepted and started as an update is (above), and that was the reload. A pack that is switched off is only read again.
1. The runtime is loaded afresh. When that fails it throws: what ran runs on, and a pack that wasn't running has the failure as its load problem.
2. `replacePack` puts it in the place of what ran, whose systems stop (`replacePackRuntime`), or it is registered, for a pack that wasn't running. A refusal leaves what ran as it is.
3. The old `onShutdown` is called, the catalog is read again, and `initializePack` brings the pack's data up to date. A reload can be the first this app has seen of a pack whose files were placed while it ran: the folder is what makes it installed. An error there rolls back what it wrote and is logged, and the systems are started all the same, since what ran before is gone. The exception is a pack with a migration still to run (the one that failed, or one that was rolled back with what failed after it): its new code would run over rows in the old form, so it is stopped and the reload fails with why.
4. The bus is sent `RELOAD_PACK` with the old and the new system ids: it starts those that are registered and sends them `CLIENT_CONNECTED`, then asks them to publish.
5. The bus is sent `PACK_CHANGED`.

`PACK_CHANGED { packId }` goes to every running system once a change is complete, and the bus then asks each to publish (`SEND_STATE`) — which is how systems that read what a pack registers or content send their data again, without any of them handling the fact. It's never sent between unregistering a pack and registering it again: a system reading another pack's services then would find them gone. Importing a pack's content sends it too.

Migrations of the `app` line run only at boot (and in an app reset). Those of the `pack` line run whenever their pack starts: at boot, on activation (install, update, enable) and on reload, each against the version recorded for that pack.

## Client startup data for packs with frontends

`getPacksWithClientLoadedFrontends(registry)` (`../layout.ts`) names the running packs whose build has a frontend,
by the files the build had when it was loaded, whatever is on disk since. The app bus
(`createAppBus()` in `apack-host/src/bus/app.ts`) skips these packs when broadcasting a connection's
`CLIENT_CONNECTED`, until this window accepts their frontend.

After successful frontend acceptance, the window asks `clientReady` of `host/packs`, which
sends the pack's systems `CLIENT_CONNECTED` and asks them to publish. A failed frontend remains unloaded,
including one whose replacement was refused, and may retry on a later load request; it is never announced ready. Reconnection accepts fresh bindings.

## How a window gets a pack's frontend

Each running pack in the `catalog` view (`LoadedPackEntry`) has its manifest, its registration id, its build's revision and, for a build
that has them, the names of its frontend entry and stylesheet. A window loads them from `pack://{packId}/builds/{buildRevision}/…`, so
what the entry imports by a relative path is of the same build. The main process serves a file only when the build that is installed is
that one and the file is as it was built; it never serves a changed file, or another build's in its place. A development frontend
(`apack pack dev`) comes from the dev server the view names (`developmentBaseUrl`), in that server's own module graph.

`createPackFrontends` (`features/packs/fe/frontends.ts`) imports the entry, whose default export is the pack's frontend, binds it to the
manifest and registers it (`registerPackFE`) once its styles have loaded; the host's guide has the rules. Only then is
`PACK_FRONTEND_LOADED` told and the pack's systems hear of the window. A pack without a frontend is loaded at once, with nothing to
register. Pack code never reaches the window's registry: the SDK has what may be read of it.

## Tests

`packages/apack-host/tests/packs/runtime/` runs on the SDK's test host (`test-host.ts`: `startTestRuntime({ appVersion, packs: registry })`, with the `registry` it exports, which the specs pass to the runtime): `loader` (one load path for every pack, the shipped-first order, what is refused before it runs), `apply`, `lifecycle`, `dev-install`, `stop`, `start-atomicity` (a start that throws keeps none of its `onInit`, migration or apply rows, and a pack that can't start is left out at a start of the app), `reload`, `activation-outcome`, `bridge-leaves`, `load-messages` and `sdk-bridge-drift` (its check of default-setup's built runtime is skipped until that is built). A build to load is written with `@apackdev/host/testing/builds` (`writeRunnableBuild`), from the text of a definition. `tests/bus/app-bus.spec.ts` runs `createAppBus(registry)` on the test host. Elsewhere: `packages/server/tests/runtime/bus-client-connected.spec.ts` (the app bus on the API's transport) and `packages/apack-cli/tests/commands/scaffold.integration.spec.ts` (a new pack built, installed and registered).
