import * as fs from 'fs';
import * as path from 'path';
import { createLogger } from '@apackdev/sdk/logger';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { packSystemIds } from '../contributions.ts';
import type { PackRegistry } from '../registry.ts';
import { pendingPackMigrations } from '../../migrations/index.ts';
import { installShippedPacks } from '../installer.ts';
import { readPackRecord } from '../installed.ts';
import { activationProblem } from './activation-outcome.ts';
import { loadSingleExternalPack, registerExternalPacks } from './loader.ts';
import { initializePack, replacePackRuntime, teardownPack, type PackBusTarget } from './lifecycle.ts';
import { beginPlacement } from './placement.ts';

const logger = createLogger('pack-reload');

/**
 * Reloads a pack after a rebuild: its built runtime is re-required from its own directory, its systems are
 * stopped and respawned, and its data is brought up to date. Throws saying what went wrong, which may be after the
 * new build has taken over: its `onInit` threw, say, or its content couldn't be applied.
 *
 * **The caller says which pack, never what kind of pack it is.** The registry already knows which directory
 * the pack was loaded from, and a caller that could claim otherwise could ask for a reload of a pack the app
 * does not have in the place it says.
 */
export async function reloadPackById(registry: PackRegistry, packId: string, bus: PackBusTarget): Promise<void> {
  const { packsDir } = resolveAppEnvironment();
  // Refresh app-managed copies when the shipped source changes; user-owned forks stay in place.
  const shippedDir = process.env.SHIPPED_PACKS_DIR;
  if (shippedDir) {
    const placement = beginPlacement(registry, bus);
    for (const result of await installShippedPacks(shippedDir, packsDir, {
      ...placement.options,
      only: packId,
      beforePlace: (manifest) => registry.catalog.assertPackSettings(manifest),
    })) {
      // The author's edit is the point of the reload, so a refresh that failed is the answer rather than a
      // note beside a reload of the previous build
      if (result.outcome === 'failed')
        throw new Error(`Could not refresh the installed copy of ${packId}, which this app ships: ${result.error}`);
      if (result.outcome === 'installed' || result.outcome === 'updated')
        logger.info(`Refreshed the installed copy of ${packId} from ${shippedDir}`);
    }
    if (placement.placed()) {
      placement.start(`${packId} was reloaded`);
      return;
    }
  }

  if (!readPackRecord(packId).enabled) {
    registry.refreshCatalog(packsDir);
    bus.send({ type: 'PACK_CHANGED', packId });
    return;
  }
  const problem = await reloadInPlace(registry, packId, path.join(packsDir, packId), bus);
  if (problem) throw new Error(`${packId} was reloaded, but ${problem}`);
}

/** Loads what is in the pack's directory now over what runs; answers what went wrong once it had, and throws before */
async function reloadInPlace(registry: PackRegistry, packId: string, packDir: string, bus: PackBusTarget): Promise<string | undefined> {
  if (!fs.existsSync(packDir)) {
    throw new Error(`Pack directory not found: ${packDir}`);
  }
  if (!fs.existsSync(path.join(packDir, 'apack.json'))) {
    throw new Error(`No apack.json found in ${packDir}`);
  }

  // Candidate refusal leaves the incumbent's accepted resources untouched.
  const previous = registry.getPackRegistration(packId);
  const oldSystemIds = previous ? packSystemIds(previous) : [];
  logger.info(`Reloading pack: ${packId}`);
  const loaded = loadSingleExternalPack(registry, packDir);
  if ('problem' in loaded) {
    if (!previous) registry.recordLoadProblem(packId, loaded.problem);
    throw new Error(`Failed to load pack ${packId} after rebuild: ${loaded.problem}`);
  }
  if (previous) {
    try {
      for (const problem of replacePackRuntime(registry, loaded, bus)) {
        logger.error(`Pack ${packId} replaced, but old binding cleanup failed: ${problem}`);
      }
    } catch (error) {
      logger.error(`Pack ${packId} replacement registration refused`, error as Error);
      throw new Error(`Failed to register pack ${packId}: ${errorMessage(error)}`);
    }
  } else if (registerExternalPacks(registry, [loaded]).length === 0) {
    throw new Error(`Failed to register pack ${packId}: ${registry.loadProblem(packId) ?? 'see the app logs'}`);
  }

  void registry.runShutdownHooksForKey(packId);
  const onShutdown = loaded.registration.lifecycle?.onShutdown;
  if (onShutdown) registry.registerShutdownHook(onShutdown, packId);
  // By here the old registration is gone and its shutdown hooks have run, so whatever happens to the pack's data its
  // systems are restarted, or the pack is stopped as a whole: a throw that escaped would leave the fresh registration
  // live with nothing running.
  let problem: string | undefined;
  try {
    registry.refreshCatalog(resolveAppEnvironment().packsDir);
    initializePack(registry, loaded.registration);
    problem = activationProblem(registry, packId, true);
  } catch (error) {
    // Its rows, as the last build left them, wait for a migration of this one, so its code can't run over them
    if (registry.packMigrationTargets('pack', [packId]).some((pack) => pendingPackMigrations(pack).length > 0)) {
      await teardownPack(registry, packId, bus, `initialization failed: ${errorMessage(error)}`);
      return activationProblem(registry, packId, false);
    }
    problem = `its data wasn't brought up to date: ${errorMessage(error)}`;
    logger.error(`Pack ${packId} reloaded, but ${problem}`);
  }

  const newSystemIds = packSystemIds(loaded.registration);
  bus.send({ type: 'RELOAD_PACK', packId, systemIds: [...new Set([...oldSystemIds, ...newSystemIds])] });
  bus.send({ type: 'PACK_CHANGED', packId });
  logger.info(`Pack reloaded: ${packId} (${newSystemIds.length} systems)`);
  return problem;
}
