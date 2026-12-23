// ⚠️  NODE-ONLY barrel — re-exports modules that use fs, path, child_process, process.env.
// FE-reachable SDK modules must NEVER import from this barrel; import from
// '@apackdev/sdk/utils/pure' (or a specific sub-path like './compare-versions') instead.

// --- Pure utilities (environment-agnostic, re-exported for backend convenience) ---
export * from './pure.ts';

// --- Paths (direct) ---
export {
  getUserDataPath,
  _getLmdbPath,
  _getRunHistoryPath,
  _getSecretsFilePath,
  _getMediaPath,
  ensureDirectoryExists,
  createExportDir,
  _resolvePath,
  _appDataPaths,
  _packDataDir,
  type _AppDataPaths,
} from './paths.ts';

// --- Media (direct) ---
export {
  extractMediaRefs,
  copyMediaByRef,
  rewriteMediaUrls,
  copyFlatMedia,
  resolveMedia,
  readMediaBuffer,
  storeMedia,
  extractAndResolveImages,
  extractImageParts,
  stripMediaRefs,
  restoreJsonMediaRefs,
  restoreMarkdownMediaRefs,
} from './media.ts';
export type { MediaRef, ResolvedMedia, ImagePart } from './media.ts';

// --- Export utilities (direct) ---
export { writeExportJson, writeExportFile, stripInternalFields, toSlug, uniqueFilename } from './export.ts';

// --- Content (direct) ---
export { importCompiledContent, loadJSON, selectsAll, filterBySelection, registeredContentKeys, applyRecord } from './apply.ts';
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
