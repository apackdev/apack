// What a pack is once it is built and released, and what may be believed of one. Everything here reads or compares plain data,
// so it runs anywhere: no file on a disk, no Node module and no code of a pack.
export { FRONTEND_ENTRY, GENERATED_DIR, isSystemFile, PACK_FILE, PACK_LAYOUT, PACK_LAYOUT_VERSION } from './layout.ts';
export type { BuildFiles } from './files.ts';
export { UNLISTED_FILES, verifyBuild, type PackIntegrity } from './integrity.ts';
export { DESCRIBES_THE_PACK, parseBuild, type DescribedBuild } from './build.ts';
export { PACK_SNAPSHOT_FORMAT, parseManifest, snapshotFormatProblem, type PackSnapshot } from './read.ts';
export { _assertArchiveEntries, unpackArchive, type ArchivedFile, type ArchiveEntry, type UnpackedArchive } from './archive.ts';
export { checksumIn, parseRelease, RELEASE_ENDINGS, type PackRelease, type ReleaseFiles, type ReleaseLimits } from './release.ts';
export { isHostCompatible } from './host-compatibility.ts';
// What a pack says of itself, whose type is the SDK's
export type { PackManifest } from '@apackdev/sdk/framework';
