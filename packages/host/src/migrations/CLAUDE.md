# Migrations

A change to stored data that comes with a version. The app has none today and the shipped pack none either: add one for
a change people's data needs, not for an installation there might be.

**Everything else reads and writes the shape there is now: do not add aliases, fallback readers or invalid-value
exemptions.** Converting a developer's backup is a separate act, on a copy, and no part of a start or an import.

## The two lines

A pack says which version each of its migrations goes by. Where the pack came from decides nothing.

| | `migrations.app` | `migrations.pack` |
|---|---|---|
| Its key is a version of | the app | the pack |
| It runs at | a start, a reset, a restored backup | these, and when the pack is installed, updated, reloaded or turned on |
| It runs for | recorded < key <= the app's version | recorded < key <= the pack's version |
| When nothing is recorded | the data is new, and none runs | every one runs, so on a first install too |
| Recorded in `AppState` as | `version`, one for all packs | `packVersions`, one for each pack |

A prerelease counts as its release, on both lines: what is for 0.4.0 runs at 0.4.0-beta.1. The version recorded is the
prerelease's own, so it runs once there, and again for each later prerelease and for 0.4.0 itself. A development build
runs, at every start, each of the app's line whose key is above the version it records.

## Writing one

`apack pack add migration 0.2.0`, with `--app` for the app's line, writes the file and names it in `pack.ts`
(`definePack({ migrations })`).

- **It is for the next release**, and what one release changes is one file. **Never bump `package.json` version
  manually**: the release does that, and the migration is there before it.
- **It changes only what still needs it**, since the table has it run more than once.
- Each is one unit. When one throws, nothing of it is kept, the ones after it don't run and no version is recorded, so
  the next start tries again. After one of the app's, no pack's runs and no content is written.
- **A pack doesn't run when one of its own line failed**, since its code and its content are made for rows that went
  through it. None of its new content is written, the other packs go on, and Settings shows why under the pack:
  `its migration to 1.1.0 failed: …`. Turning it off and on is a next start too. When it is being installed, updated,
  reloaded or turned on, its whole start is one unit, so nothing of that is kept either.
- **A pack that was off, or didn't start, when an updated app first ran misses what that update had for it on the app's
  line**, because the version is recorded once for all.

`packages/host/tests/migrations/runner.spec.ts` holds the table, and
`packages/host/tests/packs/runtime/start-atomicity.spec.ts` what a failed one leaves at each way a pack starts. What a
window keeps in its own storage has a runner of its own, `packages/host/src/fe/window-storage/`.
