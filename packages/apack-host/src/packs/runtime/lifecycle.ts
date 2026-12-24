import * as fs from 'fs';
import * as path from 'path';
import { createLogger } from '@apackdev/sdk/logger';
import { boundEars } from '@apackdev/sdk/ears';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import type { PackLifecycleHooks } from '@apackdev/sdk/framework';
import type { BackendBus } from '../../bus/bus.ts';
import type { LoadedPack, PackRegistry } from '../registry.ts';
import { loadSingleExternalPack, clearPackRequireCache, registerExternalPacks } from './loader.ts';
import { runPackMigrations } from '../../migrations/index.ts';
import { applyPacks } from './apply.ts';
import { shutDownPacks } from './stop.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('pack-lifecycle');

/** The part of the bus that hears of changes to packs */
export type PackBusTarget = Pick<BackendBus, 'send'>;

/**
 * Resolve when the bus has requested stop, drained earlier messages and run the retirement callback.
 * The pinned runtime can still be awaiting an asynchronous exit handler then. A caller that wants to reuse
 * an exclusive resource must wait separately for its owner to confirm release.
 *
 * `problem` is why the pack can't go on, when that is what stops it: it is the pack's load problem from then on.
 */
export function teardownPack(registry: PackRegistry, packId: string, busActor: PackBusTarget, problem?: string): Promise<void> {
  const systemIds = registry.getRegisteredPackSystemIds(packId);

  if (problem === undefined) logger.info(`Tearing down pack: ${packId}`);
  else logger.error(`Pack ${packId} can't go on: ${problem}`);

  const finish = () => {
    const registration = registry.getPackRegistration(packId);
    void shutDownPacks([registration?.lifecycle]);
    // Before it is unregistered, which is when whoever shows the packs reads them again. What stopped it loading before is
    // no longer its state: it is disabled, gone, or about to be activated again
    if (problem === undefined) registry.clearLoadProblem(packId);
    else registry.recordLoadProblem(packId, problem);

    if (registration) registry.unregisterPack(packId);
    else logger.info(`Pack ${packId} was not previously registered`);

    const packDir = path.join(resolveAppEnvironment().packsDir, packId);
    if (fs.existsSync(packDir)) {
      clearPackRequireCache(packDir);
    }

    // The systems still running read what the pack registered (its slash commands, say)
    busActor.send({ type: 'PACK_CHANGED', packId });

    logger.info(`Pack torn down: ${packId} (${systemIds.length} systems stopped)`);
  };
  return new Promise((resolve) => {
    const finished = () => {
      try {
        finish();
      } finally {
        resolve();
      }
    };
    if (systemIds.length > 0) busActor.send({ type: 'TEARDOWN_PACK', packId, systemIds, afterStop: finished });
    else finished();
  });
}

/** What of a pack still runs, or has yet to be ended, once another build has taken its place */
export interface ReplacedPack {
  readonly lifecycle?: PackLifecycleHooks;
  readonly systemIds: readonly string[];
}

/** What runs of a pack, for who is about to put another build in its place */
export function runningPack(registry: PackRegistry, packId: string): ReplacedPack | undefined {
  const registration = registry.getPackRegistration(packId);
  return registration ? { lifecycle: registration.lifecycle, systemIds: registry.getRegisteredPackSystemIds(packId) } : undefined;
}

/** Has another build of a pack run in place of `replaced`, whose systems stop. Throws when it can't, and what ran runs on */
export function replacePackRuntime(registry: PackRegistry, pack: LoadedPack, { systemIds }: ReplacedPack, busActor: PackBusTarget): void {
  registry.replacePack(pack);
  busActor.send({ type: 'TEARDOWN_PACK', packId: pack.manifest.id, systemIds: [...systemIds] });
}

/**
 * Loads, registers and starts an installed pack as a boot starts it: its onInit, its migrations, then its content
 * (hash-checked, so unchanged data isn't imported again). Returns false when it can't be read, loaded or registered,
 * with why recorded as the pack's load problem in `registry`.
 */
export function activatePack(registry: PackRegistry, packId: string, busActor: PackBusTarget): boolean {
  const { packsDir } = resolveAppEnvironment();
  registry.refreshCatalog(packsDir);
  const packDir = path.join(packsDir, packId);

  const failed = (problem: string): false => {
    logger.error(`Failed to load pack ${packId}: ${problem}`);
    registry.recordLoadProblem(packId, problem);
    return false;
  };

  if (!fs.existsSync(packDir)) return failed(`pack directory not found: ${packDir}`);

  const pack = loadSingleExternalPack(registry, packDir);
  if ('problem' in pack) return failed(pack.problem);

  // A refused registration is recorded as the load problem by registerExternalPacks
  if (registerExternalPacks(registry, [pack]).length === 0) {
    logger.error(`Failed to register pack ${packId}`);
    return false;
  }
  return startAcceptedPack(registry, pack, busActor);
}

/**
 * Accept the candidate currently at its final install path, preserving the incumbent on refusal.
 * Call the returned starter only after filesystem publication succeeds: initialization can write data.
 */
export function acceptInstalledPack(registry: PackRegistry, packId: string, busActor: PackBusTarget): () => boolean {
  const packDir = path.join(resolveAppEnvironment().packsDir, packId);
  const replaced = runningPack(registry, packId);
  try {
    const pack = loadSingleExternalPack(registry, packDir);
    if ('problem' in pack) throw new Error(`Failed to load pack ${packId}: ${pack.problem}`);
    if (replaced) replacePackRuntime(registry, pack, replaced, busActor);
    else registry.registerPack(pack);
    return () => startAcceptedPack(registry, pack, busActor, replaced);
  } catch (error) {
    clearPackRequireCache(packDir);
    throw error;
  }
}

/**
 * A pack's `onInit`, its pack-line migrations and its content apply, as one unit. A throw from any of them undoes
 * what all three wrote, so a pack whose start failed leaves none of its rows behind. The caller handles the failure
 * outside this call, which is what lets the unit see the throw.
 */
export function initializePack(registry: PackRegistry, { manifest: { id: packId }, registration: { lifecycle } }: LoadedPack): void {
  boundEars().transact(() => {
    if (lifecycle?.onInit) boundEars().transact(() => lifecycle.onInit!());
    const [failed] = runPackMigrations(registry.packMigrationTargets('pack', [packId]));
    if (failed) throw new Error(failed.problem);
    applyPacks(registry.packContentTargets([packId]));
  });
}

function startAcceptedPack(registry: PackRegistry, pack: LoadedPack, busActor: PackBusTarget, replaced?: ReplacedPack): boolean {
  const packId = pack.manifest.id;
  const systemIds = registry.getRegisteredPackSystemIds(packId);
  const affectedSystemIds = [...new Set([...(replaced?.systemIds ?? []), ...systemIds])];
  void shutDownPacks([replaced?.lifecycle]);
  try {
    registry.refreshCatalog(resolveAppEnvironment().packsDir);
    initializePack(registry, pack);
  } catch (error) {
    void shutDownPacks([pack.registration.lifecycle]);
    registry.unregisterPack(packId);
    if (affectedSystemIds.length) busActor.send({ type: 'TEARDOWN_PACK', systemIds: affectedSystemIds });
    busActor.send({ type: 'PACK_CHANGED', packId });
    const problem = `initialization failed: ${errorMessage(error)}`;
    logger.error(`Failed to start accepted pack ${packId}: ${problem}`);
    registry.recordLoadProblem(packId, problem);
    return false;
  }

  if (replaced) {
    busActor.send({ type: 'RELOAD_PACK', packId, systemIds: affectedSystemIds });
    busActor.send({ type: 'PACK_CHANGED', packId });
  } else {
    busActor.send({ type: 'PACK_CHANGED', packId });
    if (systemIds.length) busActor.send({ type: 'ACTIVATE_PACK', packId, systemIds });
  }
  logger.info(`Pack activated: ${packId} (${systemIds.length} systems started)`);
  return true;
}
