import { PACK_SNAPSHOT_FORMAT } from '../../pack-format/index.ts';
import { getAppVersion, resolveAppEnvironment } from '@apackdev/sdk/utils';
import { readPackRecord } from '../installed.ts';
import type { InstallOptions } from '../installer.ts';
import type { PackRegistry } from '../registry.ts';
import { activationProblem } from './activation-outcome.ts';
import { acceptInstalledPack, type PackBusTarget } from './lifecycle.ts';

/**
 * The running app's part in putting a build where its pack runs from. `options` go to whichever install places the
 * files: the build is accepted while the one it replaces is still there, so a refused one changes nothing. `start` then
 * runs it, once the files are in place. `enables` is for an install that turns the pack on.
 */
export function beginPlacement(registry: PackRegistry, bus: PackBusTarget, { enables = false }: { enables?: boolean } = {}) {
  const { packsDir, installedPacksFile } = resolveAppEnvironment();
  let placed: { id: string; run?: () => boolean } | undefined;
  let unconfirmed: Error | undefined;
  return {
    options: {
      installedPacksFile,
      hostVersion: getAppVersion(),
      packFormat: PACK_SNAPSHOT_FORMAT,
      onUnconfirmed(error) {
        unconfirmed = error;
      },
      beforePlace(manifest) {
        registry.catalog.assertFits({ manifest, enabled: enables || readPackRecord(manifest.id).enabled });
      },
      accept({ id }) {
        placed = { id, run: readPackRecord(id).enabled ? acceptInstalledPack(registry, id, bus) : undefined };
      },
    } satisfies InstallOptions,
    /** Whether a build was put in place */
    placed: () => placed !== undefined,
    /**
     * Starts what was put in place, unless its pack is disabled. Throws what is wrong when something is, the build
     * being in place all the same: it didn't start, its content couldn't be applied, or it may not survive a power
     * loss. `did` says what was done.
     */
    start(did: string): void {
      if (!placed) throw new Error('No build was put in place');
      let problem: string | undefined;
      if (placed.run) {
        problem = activationProblem(registry, placed.id, placed.run());
      } else {
        registry.refreshCatalog(packsDir);
        bus.send({ type: 'PACK_CHANGED', packId: placed.id });
      }
      if (unconfirmed || problem) {
        throw new Error([unconfirmed?.message, problem && `${did}, but ${problem}`].filter(Boolean).join(' '));
      }
    },
  };
}
