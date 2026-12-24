// Which packs a packs folder has. A folder in it is what makes a pack installed, so one whose build can't be read is there
// too, with why.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveAppEnvironment } from '@apackdev/sdk/utils';
import type { PackManifest } from '@apackdev/sdk/framework';
import { PACK_ID_PATTERN } from '@apackdev/sdk/define';
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { packRecord, packRecords, type PackRecord } from './installed.ts';
import { readPackBuild, type PackBuild } from './layout.ts';
import { interruptedReplacementProblem } from './staging.ts';

const logger = createLogger('pack-discovery');

/** The folders of the packs in `packsDir`. A hidden one is an install that isn't in place yet */
export function discoverPackDirectories(packsDir: string): string[] {
  if (!fs.existsSync(packsDir)) return [];
  return fs
    .readdirSync(packsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => path.join(packsDir, entry.name));
}

export type InstalledPackBuild = { id: string; dir: string } & ({ build: PackBuild; problem?: never } | { build?: never; problem: string });

/** The build in the folder of an installed pack, which is named after it */
export function readInstalledPackBuild(dir: string): PackBuild {
  const id = path.basename(dir);
  if (!PACK_ID_PATTERN.test(id)) throw new Error(`The folder "${id}" isn't named like a pack`);
  const interrupted = interruptedReplacementProblem(dir);
  if (interrupted) throw new Error(interrupted);
  const build = readPackBuild(dir);
  if (build.manifest.id !== id) throw new Error(`The folder "${id}" contains another pack, "${build.manifest.id}"`);
  return build;
}

/** Every pack in `packsDir`: its build, or why that can't be read */
export function readInstalledPackBuilds(packsDir: string): InstalledPackBuild[] {
  return discoverPackDirectories(packsDir).map((dir) => {
    const id = path.basename(dir);
    try {
      return { id, dir, build: readInstalledPackBuild(dir) };
    } catch (error) {
      return { id, dir, problem: errorMessage(error) };
    }
  });
}

/** The packs in `packsDir` whose builds can be read */
export function discoverPacks(packsDir: string): DiscoveredPack[] {
  return readInstalledPackBuilds(packsDir).flatMap((entry) => {
    if (!entry.build) {
      logger.warn(`Skipping ${entry.id}: ${entry.problem}`);
      return [];
    }
    return [{ manifest: entry.build.manifest, dir: entry.dir }];
  });
}

/** A pack found in a packs directory, with the manifest read from it */
export interface DiscoveredPack {
  manifest: PackManifest;
  dir: string;
}

/** A pack the app has: what its directory says, with what the app has recorded about it. */
export interface InstalledPack extends DiscoveredPack {
  record: PackRecord;
}

/** The packs an install, an update or a toggle can act on, switched on or off, with what the app has recorded about each */
export function installedPacks(packsDir = resolveAppEnvironment().packsDir): InstalledPack[] {
  const records = packRecords();
  return discoverPacks(packsDir).map((pack) => ({ ...pack, record: packRecord(pack.manifest.id, records) }));
}
