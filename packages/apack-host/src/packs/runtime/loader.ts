// The code of the installed packs: loaded from each one's build, and bound to its manifest.
import * as fs from 'node:fs';
import Module from 'node:module';
import * as path from 'node:path';
import { isHostCompatible } from '@apackdev/pack-format';
import type { Pack } from '@apackdev/sdk/define';
import { getAppVersion, resolveAppEnvironment } from '@apackdev/sdk/env';
import type { PackRegistration } from '@apackdev/sdk/framework';
import { createLogger } from '@apackdev/sdk/logger';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { findSdkVersion } from '../../build/shared-deps.ts';
import { bindPack } from '../bind.ts';
import { readInstalledPackBuild } from '../discovery.ts';
import { forgetPacksExcept } from '../installed.ts';
import { PACK_LAYOUT, type PackBuild } from '../layout.ts';
import { packLoadFailed, packRegistered } from '../load-messages.ts';
import type { LoadedPack, PackRegistry } from '../registry.ts';
import { pendingPlacementIds } from '../staging.ts';
import { withHostResolution } from './bridge.ts';

// Always use createRequire — esbuild's require shim is a Proxy without .cache
const esmRequire = Module.createRequire(import.meta.url);
const logger = createLogger('pack-loader');

let hostSdkMajor: string | undefined;
function getHostSdkMajor(): string {
  if (hostSdkMajor === undefined) {
    try {
      hostSdkMajor = findSdkVersion(path.dirname(esmRequire.resolve('@apackdev/sdk/package.json')))?.split('.')[0] ?? '';
    } catch {
      hostSdkMajor = '';
    }
  }
  return hostSdkMajor;
}

/** Why the loader didn't load an installed pack, said as Settings shows it after "This pack isn’t running:" */
export interface PackLoadProblem {
  problem: string;
}

/** Loads the code of the pack in `dir`, or says why it can't. `build` is for who has just read it */
export function loadSingleExternalPack(
  registry: Pick<PackRegistry, 'catalog'>,
  dir: string,
  build?: PackBuild,
): LoadedPack | PackLoadProblem {
  const id = path.basename(dir);
  const skipped = (problem: string): PackLoadProblem => {
    logger.warn(`Skipping ${id}: ${problem}`);
    return { problem };
  };
  try {
    build ??= readInstalledPackBuild(dir);
    registry.catalog.assertFits({ manifest: build.manifest, enabled: true });
  } catch (error) {
    return skipped(errorMessage(error));
  }
  const { manifest, snapshot, integrity, revision } = build;
  const appVersion = getAppVersion();
  if (!isHostCompatible(manifest.hostVersion, appVersion)) {
    return skipped(`it requires apack ${manifest.hostVersion}, and this is version ${appVersion}`);
  }
  const sdkMajor = snapshot.sdkVersion?.split('.')[0];
  if (sdkMajor && getHostSdkMajor() && sdkMajor !== getHostSdkMajor()) {
    logger.warn(`Pack ${id} was built with SDK v${snapshot.sdkVersion}, and this app has major version ${getHostSdkMajor()} of it`);
  }
  try {
    const registration = loadRuntime(build, dir);
    return { registration, manifest, dir, build: { revision, files: integrity.files } };
  } catch (error) {
    logger.error(`Failed to load ${id} runtime (${PACK_LAYOUT.runtimeEntry}): ${errorMessage(error)}`, error as Error);
    return { problem: `its runtime (${PACK_LAYOUT.runtimeEntry}) threw: ${errorMessage(error)}` };
  }
}

function loadRuntime({ manifest }: PackBuild, dir: string): PackRegistration {
  // The code that is installed now, in modules of this load's own: those of an earlier load are bound to what loaded them
  clearPackRequireCache(dir);
  return withHostResolution(() => {
    const { default: pack } = esmRequire(path.join(dir, PACK_LAYOUT.runtimeEntry)) as { default?: Pack };
    if (!pack?.definition) throw new Error('it has no pack for its default export');
    return bindPack(manifest, pack);
  });
}

export function clearPackRequireCache(packDir: string): void {
  // Node keys its cache by real path; callers may name the installed tree through a symlink.
  const prefixes = [path.resolve(packDir), ...(fs.existsSync(packDir) ? [fs.realpathSync(packDir)] : [])].map((dir) => dir + path.sep);
  for (const key of Object.keys(esmRequire.cache)) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) delete esmRequire.cache[key];
  }
}

/** Loads the code of every installed pack that is on, in the catalog's order. Why one isn't loaded is its load problem in `registry` */
export function loadExternalPacks(registry: Pick<PackRegistry, 'recordLoadProblem' | 'catalog' | 'refreshCatalog'>): LoadedPack[] {
  const { packsDir } = resolveAppEnvironment();
  const discovered = registry.refreshCatalog(packsDir);
  // Recovery can leave an incumbent hidden while its journal still needs attention.
  try {
    const keep = pendingPlacementIds(packsDir);
    for (const entry of discovered) keep.add(entry.id);
    forgetPacksExcept(keep);
  } catch (error) {
    logger.warn('Cannot establish which pack records are safe to prune', error as Error);
  }

  const { packs, problems } = registry.catalog.getSnapshot();
  for (const { id, message, enabled } of problems) if (enabled) logger.warn(`Skipping ${id}: ${message}`);
  const builds = new Map(discovered.flatMap(({ id, build }) => (build ? [[id, build] as const] : [])));
  const toLoad = packs.flatMap(({ manifest: { id }, dir, enabled }) =>
    dir !== undefined && enabled && builds.has(id) ? [{ id, dir, build: builds.get(id) }] : [],
  );
  if (toLoad.length > 0) logger.info(`Loading ${toLoad.length} pack(s)`);
  return toLoad.flatMap(({ id, dir, build }) => {
    const pack = loadSingleExternalPack(registry, dir, build);
    if (!('problem' in pack)) return [pack];
    registry.recordLoadProblem(id, pack.problem);
    return [];
  });
}

/** Registers each of `packs`, and answers those that were. Why one was refused is its load problem in `registry` */
export function registerExternalPacks(registry: PackRegistry, packs: readonly LoadedPack[]): LoadedPack[] {
  return packs.filter((pack) => {
    const { id } = pack.manifest;
    try {
      registry.registerPack(pack);
      logger.info(packRegistered(id, registry.getRegisteredPackSystemIds(id).length));
      return true;
    } catch (error) {
      logger.error(`${packLoadFailed(id)}:`, error as Error);
      registry.recordLoadProblem(id, `its registration was refused: ${errorMessage(error)}`);
      return false;
    }
  });
}

/** Loads and registers every installed pack that is on */
export function loadAppPacks(registry: PackRegistry): { loaded: LoadedPack[] } {
  return { loaded: registerExternalPacks(registry, loadExternalPacks(registry)) };
}
