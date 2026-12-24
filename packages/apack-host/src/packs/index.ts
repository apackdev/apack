// The packs as files and records: what tools, tests and the app's own start take of them. `/packs/runtime` is what runs
// their code, which this never imports, since the CLI imports this.

// The registered packs, an instance for each app (its composition root), test file or build
export { createPackRegistry } from './registry.ts';
export type { LoadedPack, PackRegistry, RunningPack } from './registry.ts';

// A pack's code, bound to what its manifest says of it
export { bindPack } from './bind.ts';

// What is installed
export { installedPackCatalog, type CatalogProblem, type CatalogSnapshot } from './catalog.ts';
export { readAppPackSources } from './app-sources.ts';
export { packRecords, readInstalledPacks, recordUserInstall, type PackRecord } from './installed.ts';

/**
 * The log lines a test harness reads to tell what became of a pack.
 *
 * A pack's backend leaves no other trace a test can see: one with no frontend shows no surface. So the log is the
 * signal, and these are the sentences it is made of, for the code that writes them and `@apackdev/testing` both, so that
 * rewording one is a change to the other and not a suite that fails somewhere else saying something untrue.
 */
export { PACK_LOAD_MESSAGES } from './load-messages.ts';

export { installPack, installPackFromLocal, installShippedPacks, uninstallPack } from './installer.ts';
export { recordHostCompatibility, readHostCompatibility } from './host-info.ts';
export { prepareHostDataDirs } from './staging.ts';

// Pack layout (build output, release archive and installed layout)
export {
  PACK_LAYOUT,
  packManifestFile,
  readManifestFile,
  sealPackBuild,
  stagePack,
  verifyPack,
  readPackIntegrity,
  readPackBuild,
  packBuildRevision,
  createPackArchive,
  extractPackArchive,
  getLoadedPackEntries,
} from './layout.ts';
export type { LoadedPackEntry, PackArchive, PackBuild, PackIntegrity } from './layout.ts';

export { compileSettingsDefinition, settingsDefinitionProblems } from '../features/settings/compile.ts';
