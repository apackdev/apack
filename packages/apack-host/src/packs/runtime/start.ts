// The packs' start over hydrated data, as a boot and an app reset (services.appData.reset()) run it
import type { Ears } from '@elmdb/ears';
import { boundEars } from '@apackdev/sdk/ears';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { runAppMigrations, runPackMigrations } from '../../migrations/index.ts';
import type { PackRegistry } from '../registry.ts';
import { applyPacks } from './apply.ts';

/** Stops a pack that can't go on, and keeps why as its load problem (`teardownPack`, on the bus the packs' systems run on) */
export type StopPack = (packId: string, problem: string) => Promise<void>;

/**
 * Each registered pack's onInit, then the app's and each pack's migrations, then every pack's content, unless the app's
 * migrations failed. A pack of which its onInit or a migration of its own failed is stopped, and the others go on.
 */
export async function startPacks(registry: PackRegistry, stopPack: StopPack, engine?: Pick<Ears, 'transact'>): Promise<void> {
  const transact = <T>(fn: () => T): T => (engine ?? boundEars()).transact(fn);
  for (const { packId, onInit } of registry.getLifecycleHooks()) {
    if (!onInit) continue;
    try {
      transact(() => onInit());
    } catch (error) {
      await stopPack(packId, `initialization failed: ${errorMessage(error)}`);
    }
  }

  // The versions and content revisions the packs' migrations and content read may only be in place once the app's migrations
  // ran: when one failed, nothing else runs, and the next boot retries
  if (!runAppMigrations(registry)) return;
  // `runAppMigrations` has run every pack's `app`-line migrations against the app version; this is the other
  // line, so a migration reaches one runner or the other by where its pack declared it.
  // A pack of which one failed is stopped before any content is written: its code, and what writes its content, know the
  // rows in the form that migration gives them
  for (const { packId, problem } of runPackMigrations(registry.packMigrationTargets('pack'))) await stopPack(packId, problem);

  // One call for every pack, in dependency order, so every pack gets the same treatment: a failed apply is
  // retried on the next boot, and a pack sees what the packs it depends on applied in this same run
  applyPacks(registry.packContentTargets());
}
