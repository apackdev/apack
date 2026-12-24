# Migrations (`packages/host/src/migrations`)

Versioned migrations represent deliberate future data changes. Normal settings writes and imports use
the current contract: do not add aliases, fallback readers or invalid-value exemptions for older ones. Developer backup conversion, if needed, is a separately
invoked operation on a copy; it is not part of boot or import.

## Runners

API boot and app-data reset use `startPacks()`: pack `onInit`, `runAppMigrations(registry)`,
`runPackMigrations(targets)`, then content apply. Backup import replaces the store's contents with the accepted backup's and runs
the two migration runners directly; it does not reinitialize packs or reapply their content.

| Runner | Target version | Recorded version |
| --- | --- | --- |
| `runAppMigrations` | Registered packs' `migrations.app` targets at the host app version | `AppState.version` |
| `runPackMigrations` | Each pack's declared version and `migrations.pack` targets | `AppState.packVersions[packId]` |

A pack says which line a migration is on, in its `pack.ts`: `migrations: { pack: { '1.1.0': raiseLimit }, app: { … } }`. The key is the
version it brings the rows to, and the value a `{ description, up }`, imported from a module of its own. Where the pack comes from
doesn't matter to either runner. Its manifest has the versions with their descriptions, so what a build migrates is known without
running it, and the registry has the functions: `packMigrationTargets(line, packIds?)`, each registered pack's in the order they were
registered.

The host and default-setup currently declare no migrations. Add one only for a concrete supported data change, not hypothetical
old installations. The frontend runner (`src/fe/window-storage`) operates separately on window storage.

App migrations run when `stored < target <= app version`; development runs pending targets without a cap. No
recorded app version means new data at the current version. Pack migrations run when `stored < target <= pack
version`, the version stored per pack against the one the pack declares.

**A prerelease counts as its release, on both lines**: a pack at `1.1.0-beta.1` runs its migrations to `1.1.0`, and
so does an app at that version. The recorded version is the prerelease's, so they run once for it, and again for
each later prerelease and for the release itself. SemVer build metadata does not change precedence; the recorded
value retains the full declared version.

A failure stops subsequent migrations and does not record success. `startPacks()` skips pack migrations
and content after an app migration failure; the next boot retries. Idempotent guards are required because
development/prerelease startup may run a migration again. Reset clears app data and initializes the current
state; import restores current data before running applicable versioned migrations.

**A pack of which a pack-line migration fails doesn't run**: its code, and its content, are made for rows that
went through it. `runPackMigrations` answers which packs failed and why, records their version no further, and
goes on with the others. Whoever called it stops each before any of its content is written, with
`its migration to <target> failed: <why>` as its load problem, which Settings shows under the pack:

- at a start of the app, after a reset and after an import, `startPacks` and `importBackup` by the `stopPack`
  the runtime was given (`teardownPack`). What its `onInit` wrote is kept then: the other packs' `onInit` and the
  app's migrations have written since, and only what was written last can be undone;
- when a pack is installed, updated or turned on, and on a reload, `initializePack` throws, so that nothing the
  start wrote is kept, and the pack is unregistered.

Its next start tries again: the app's, or turning it off and on.

The app-line record is currently global. A pack disabled across an app upgrade, or stopped at the first start after
one because its `onInit` threw, cannot catch up its app-line migrations independently. The replacement work must
settle a per-pack record before enabling that lifecycle; do not assume the existing runner already handles it.

## Adding a pack migration

Use `apack pack add migration <target>` for a pack version change, or add `--app` when the data follows
the host app version. The command writes the module and its line in `pack.ts`. Validate the real lifecycle that runs the change.

```ts
// src/migrations/pack-1.1.0.ts
export const pack_1_1_0: Migration = {
  description: 'Give every memo a colour',
  up() {
    // …
  },
};

// pack.ts
export default definePack({ …, migrations: { pack: { '1.1.0': pack_1_1_0 } } });
```

Do not bump release metadata by hand. Keep each transformation idempotent, test failure/retry and
version recording, and update every owned consumer with the contract change.

Coverage: `tests/migrations/runner.spec.ts` checks version lines, release/prerelease/development behavior
and failures. `tests/packs/runtime/start-atomicity.spec.ts` checks what a failed one leaves at every way a pack
starts. `tests/services/host-runtime.spec.ts` checks startup/reset ordering. API
`tests/runtime/app-reset.spec.ts` exercises reset with built packs, and `stopped-pack.spec.ts` a pack whose `onInit`
throws or whose migration fails, at a start and after a reset; `host-data-services.spec.ts` exercises
real current-format export/import, app completion and unavailable-pack override preservation.
