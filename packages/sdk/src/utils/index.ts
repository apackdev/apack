// ⚠️  NODE-ONLY barrel — re-exports modules that use fs, path, child_process, process.env.
// FE-reachable SDK modules must NEVER import from this barrel; import from
// '@apackdev/sdk/utils/pure' (or a specific sub-path like './compare-versions') instead.

// --- Pure utilities (environment-agnostic, re-exported for backend convenience) ---
export * from './pure.ts';

// --- Paths (direct) ---
export {
  _getLmdbPath,
  _getRunHistoryPath,
  _getSecretsFilePath,
  _getMediaPath,
  ensureDirectoryExists,
  createExportDir,
  _appDataPaths,
  packDataDir,
  type _AppDataPaths,
} from './paths.ts';

// --- Media (direct) ---
export { extractMediaRefs, resolveMedia, readMediaBuffer, storeMedia, copyMediaByRef, restoreMediaRefs } from './media.ts';
export type { MediaRef, ResolvedMedia } from './media.ts';

// --- Export utilities (direct) ---
export { writeExportJson } from './export.ts';

// --- Content (direct) ---
export { importCompiledContent, loadJSON, selectsAll, registeredContentKeys, applyRecord } from './apply.ts';
export type {
  ApplyResult,
  ImportResult,
  ContentSelection,
  ImportMode,
  ApplyContext,
  AppliedItem,
  ContentOffer,
  ApplyRecord,
  ContentApplier,
} from './apply.ts';

// Which app this is, and where its data lives
export {
  APP_ENVS,
  type AppEnv,
  type AppChannel,
  type AppEnvironment,
  parseAppEnv,
  appDataDirFor,
  _appDirOf,
  resolveAppEnvironment,
  _inferElectronAppEnv,
  getAppVersion,
  APP_PROCESS_ENV_VARS,
  type AppProcessEnv,
  withoutAppProcessEnv,
} from '../env/index.ts';
