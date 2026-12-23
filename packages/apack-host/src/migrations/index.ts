// The app's migrations runners: the host runs them at boot, and again in an app reset
// (services.appData.reset()). Migrations live with their packs; versions are recorded in AppState.
import { getAppVersion, resolveAppEnvironment } from '@apackdev/sdk/env';
import { boundEars } from '@apackdev/sdk/ears';
import { compareVersions, errorMessage } from '@apackdev/sdk/utils/pure';
import type { PackMigration } from '@apackdev/sdk/framework';
import { appState } from '../app-state/index.ts';
import type { PackRegistry } from '../packs/registry.ts';

/** A version without its prerelease part: a beta (`0.4.0-beta.2`) runs its release's (`0.4.0`) migrations */
const releaseOf = (version: string): string => version.replace(/[-+].*$/, '');

/**
 * The highest target the app runs, or none: a development build runs every pending migration, since
 * migrations are written for the release it's building towards
 */
function targetCap(appVersion: string): string | undefined {
  return resolveAppEnvironment().env === 'development' ? undefined : releaseOf(appVersion);
}

/** The migrations with `stored < target <= cap`, in version order */
function pending(migrations: readonly PackMigration[], stored: string, cap: string | undefined): PackMigration[] {
  return migrations
    .filter(({ target }) => compareVersions(target, stored) > 0 && (cap === undefined || compareVersions(target, cap) <= 0))
    .sort((a, b) => compareVersions(a.target, b.target));
}

/** Runs each migration, and stops at the first that fails. Answers which that was and why, or nothing when all of them ran */
function run(migrations: readonly PackMigration[], label: string): string | undefined {
  for (const m of migrations) {
    console.log(`[migration${label}] Running ${m.target}: ${m.description}`);
    try {
      boundEars().transact(() => m.up());
    } catch (error) {
      console.error(`[migration${label}] FAILED ${m.target}, skipping the rest: ${(error as Error).message}`);
      console.error((error as Error).stack);
      return `its migration to ${m.target} failed: ${errorMessage(error)}`;
    }
  }
  return undefined;
}

/**
 * Every registered pack's `app` migrations, each run when
 * `stored app version < target <= app version` (`getAppVersion()`, the bound runtime's). A prerelease counts as
 * its release; a development build runs every pending migration. Nothing runs again while the recorded version
 * is the app's, except in development.
 *
 * **Which packs' is a question this no longer asks.** A pack says which line each of its migrations is on
 * (`migrations.app` of its `pack.ts`), so a pack the app ships is here for the same reason an external one
 * is — it declared one — rather than for having been shipped. The pack line is `runPackMigrations`.
 *
 * Data without a recorded version is new and at the app version; no pack app-line migration runs.
 *
 * A failed migration stops the rest and leaves the recorded version as it was, so the next boot retries from it.
 * Returns whether every migration ran.
 */
export function runAppMigrations(registry: PackRegistry): boolean {
  const appVersion = getAppVersion();
  const cap = targetCap(appVersion);
  const recorded = appState.get().version;
  if (cap !== undefined && recorded === appVersion) return true;

  const current = appState.get().version ?? appVersion;
  const packsOnAppLine = registry.packMigrationTargets('app').flatMap(({ migrations }) => migrations ?? []);
  if (run(pending(packsOnAppLine, current, cap), '') !== undefined) return false;

  if (appState.get().version !== appVersion) boundEars().transact(() => appState.update({ version: appVersion }));
  return true;
}

/** An admitted owner's app-line callbacks; the app supplies their version cap. */
export interface AppMigrationTarget {
  readonly packId: string;
  readonly migrations?: readonly PackMigration[];
}

/** An admitted owner's pack-line callbacks and its independently declared version cap. */
export interface PackMigrationTarget extends AppMigrationTarget {
  readonly version: string;
}

/** A pack of which a migration failed. `problem` says which and why, said as Settings shows it after "It doesn't run:" */
export interface FailedPackMigration {
  readonly packId: string;
  readonly problem: string;
}

/** The version a pack's data was last brought up to */
function migratedVersion(packId: string): string {
  const { packVersions } = appState.get();
  return Object.hasOwn(packVersions, packId) ? packVersions[packId] : '0.0.0';
}

const isBehind = ({ packId, version }: PackMigrationTarget): boolean => compareVersions(migratedVersion(packId), version) < 0;

/**
 * The `pack`-line migrations a pack's rows wait for: while there are any, they aren't in the form its code reads. A
 * prerelease that has run its release's waits for none, though the version recorded is still below theirs
 */
export function pendingPackMigrations(pack: PackMigrationTarget): PackMigration[] {
  return isBehind(pack) ? pending(pack.migrations ?? [], migratedVersion(pack.packId), releaseOf(pack.version)) : [];
}

/**
 * Packs' `pack`-line migrations, each pack's run when `stored pack version < target <= declared pack version`,
 * recording the pack's version in AppState `packVersions` once they all ran. A prerelease counts as its release, as on
 * the app's line, and nothing runs again while the recorded version is the pack's. Run after `runAppMigrations`,
 * which records the app version. A pack that is not loaded (disabled) keeps its recorded version.
 *
 * Answers the packs of which one failed. **Such a pack must not go on**, since its code would run, and its content be
 * written, over rows in a form that code doesn't read. Its recorded version stays, so its next start tries again.
 */
export function runPackMigrations(packs: Iterable<PackMigrationTarget>): FailedPackMigration[] {
  const packVersions = { ...appState.get().packVersions };
  const failed: FailedPackMigration[] = [];
  let changed = false;

  for (const pack of packs) {
    const { packId, version, migrations } = pack;
    if (!migrations?.length || !isBehind(pack)) continue;
    const problem = run(pendingPackMigrations(pack), `:${packId}`);
    if (problem !== undefined) {
      failed.push({ packId, problem });
      continue;
    }
    packVersions[packId] = version;
    changed = true;
  }

  if (changed) boundEars().transact(() => appState.update({ packVersions }));
  return failed;
}
