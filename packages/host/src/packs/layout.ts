/**
 * What is where in a pack, and how a build of one is sealed, staged, archived and read. `dist/`, an archive and an
 * installed pack are laid out alike:
 *
 *   apack.json                  what the pack says of itself
 *   snapshot.json               what else there is to read of it without running it: its help, the types of its script editors
 *   integrity.json              what the build is, and the sha256 of each of its files
 *   runtime/index.cjs           its backend, which is its definition
 *   runtime/fe.js, fe.css       its frontend
 *   runtime/content/            its compiled content
 *   runtime/documents/          the pages it ships, as they are in its sources
 *   runtime/workers/            its workers
 *
 * A build is sealed once, with `integrity.json`. Staging verifies it and leaves its source maps out, the installer copies
 * a verified stage into the packs folder as it is, and the loader reads it from there.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as tar from 'tar';
import type { PackManifest } from '@apackdev/sdk/framework';
import { replaceDir } from '../replace-dir.ts';
import {
  _assertArchiveEntries,
  PACK_LAYOUT,
  PACK_LAYOUT_VERSION,
  PACK_SNAPSHOT_FORMAT,
  parseBuild,
  parseManifest,
  parseRelease,
  RELEASE_ENDINGS,
  snapshotFormatProblem,
  unpackArchive,
  type ArchiveEntry,
  type DescribedBuild,
  type PackIntegrity,
} from '@apackdev/pack-format';
import type { PackRegistry } from './registry.ts';
import type { LoadedPackEntry } from './layout-types.ts';
import { buildFilesIn, readPackIntegrity, packBuildRevision, verifyPack, sha256File, packFileHashes, listPackFiles } from './assets.ts';
import { settingsDefinitionProblems } from '../features/settings/compile.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

export { PACK_LAYOUT, PACK_LAYOUT_VERSION, type PackIntegrity } from '@apackdev/pack-format';
export type { LoadedPackEntry } from './layout-types.ts';
export { readPackIntegrity, packBuildRevision, verifyPack, sha256File, packFileHashes } from './assets.ts';

/** What a build is and says of its pack, read with the check of every file of it */
export interface PackBuild extends DescribedBuild {
  /** Which build it is, wherever it lies (`packBuildRevision`) */
  revision: string;
}

export function isPackLayout(dir: string): boolean {
  return fs.existsSync(path.join(dir, PACK_LAYOUT.integrity));
}

/** The file that says what the pack at `packRoot` is: an installed pack's own, or the one a source's build wrote. None for a source that isn't built */
export const packManifestFile = (packRoot: string): string | undefined =>
  [PACK_LAYOUT.manifest, path.join('dist', PACK_LAYOUT.manifest)]
    .map((file) => path.join(packRoot, file))
    .find((file) => fs.existsSync(file));

/** Refuses a settings schema that is none, which the pack format leaves to whoever compiles schemas */
function assertSettingsDefinitions(manifest: PackManifest): void {
  const problems = settingsDefinitionProblems(manifest);
  if (problems.length > 0) throw new Error(problems.join('; '));
}

/** What a pack says of itself in `file`. Throws, naming the file, for anything it can't be read as */
export function readManifestFile(file: string): PackManifest {
  try {
    const manifest = parseManifest(JSON.parse(fs.readFileSync(file, 'utf8')));
    assertSettingsDefinitions(manifest);
    return manifest;
  } catch (error) {
    throw new Error(`${file} isn't a pack's manifest: ${errorMessage(error)}`);
  }
}

/** Whether a pack source directory has been built in the pack layout. */
export function hasBuiltPackSections(packRoot: string): boolean {
  const dist = path.join(packRoot, 'dist');
  return fs.existsSync(path.join(dist, PACK_LAYOUT.runtimeEntry)) && fs.existsSync(path.join(dist, PACK_LAYOUT.snapshot));
}

/**
 * The packs that run, and where the windows get each one's frontend: over `pack://`, from its folder. One without a frontend
 * is listed too, since a window has to know that its systems are there
 */
export function getLoadedPackEntries(registry: Pick<PackRegistry, 'loadedPacks'>): LoadedPackEntry[] {
  return registry.loadedPacks().map(({ manifest, registrationId, build }) => {
    const has = (file: string) => (Object.hasOwn(build.files, file) ? file : undefined);
    return {
      id: manifest.id,
      registrationId,
      manifest,
      buildRevision: build.revision,
      feEntry: has(PACK_LAYOUT.feEntry),
      feStyles: has(PACK_LAYOUT.feStyles),
    };
  });
}

/** The packs whose systems hear of a window once it has loaded their frontend, rather than when it connects */
export function getPacksWithClientLoadedFrontends(registry: Pick<PackRegistry, 'loadedPacks'>): string[] {
  return getLoadedPackEntries(registry)
    .filter((pack) => pack.feEntry)
    .map((pack) => pack.id);
}

/** Writes the two files that make what a build wrote into `dir` a build: what the pack is, and what every other file has to be */
export function sealPackBuild(dir: string, manifest: PackManifest, sdkVersion?: string): PackIntegrity {
  fs.writeFileSync(path.join(dir, PACK_LAYOUT.manifest), JSON.stringify(manifest, null, 2) + '\n');
  const integrity: PackIntegrity = {
    formatVersion: PACK_LAYOUT_VERSION,
    id: manifest.id,
    version: manifest.version,
    hostVersion: manifest.hostVersion,
    sdkVersion,
    files: packFileHashes(dir),
  };
  fs.writeFileSync(path.join(dir, PACK_LAYOUT.integrity), JSON.stringify(integrity, null, 2) + '\n');
  return verifyPack(dir);
}

/** The files of a build that are installed: all but its source maps */
const stagedFileHashes = ({ files }: PackIntegrity): Record<string, string> =>
  Object.fromEntries(Object.entries(files).filter(([file]) => !file.endsWith('.map')));

/** What the pack built at `packRoot` is, and what would be installed of it */
export function readBuiltPackSource(packRoot: string): { manifest: PackManifest; files: Record<string, string>; sourceRevision: string } {
  const { manifest, integrity } = readPackBuild(builtPackDirectory(packRoot));
  const files = stagedFileHashes(integrity);
  return { manifest, files, sourceRevision: shippedPackRevision(files) };
}

/** Which version of a pack the app ships, by the files that would be installed of it */
export function shippedPackRevision(files: Readonly<Record<string, string>>): string {
  return crypto.hash(
    'sha256',
    JSON.stringify({
      layout: PACK_LAYOUT_VERSION,
      files: Object.keys(files)
        .sort()
        .map((file) => [file, files[file]]),
    }),
    'hex',
  );
}

function builtPackDirectory(packRoot: string): string {
  if (!hasBuiltPackSections(packRoot)) {
    throw new Error(
      `Pack at ${packRoot} is not built (missing dist/${PACK_LAYOUT.runtimeEntry} or dist/${PACK_LAYOUT.snapshot}). Run "apack pack build" first.`,
    );
  }
  return path.join(packRoot, 'dist');
}

/** The build of the pack at `packRoot`, checked. One in the format of another apack is for that one to read, so only its files are */
function verifiedBuildOf(packRoot: string, packFormat?: number): PackIntegrity {
  const dist = builtPackDirectory(packRoot);
  const snapshot = readSnapshotFile(dist);
  const refused = packFormat !== undefined && snapshotFormatProblem(snapshot, packFormat);
  if (refused) throw new Error(refused);
  return snapshotFormatProblem(snapshot) ? verifyPack(dist) : readPackBuild(dist).integrity;
}

/**
 * Writes what is installed of the pack built at `packRoot` into `stageDir`, which is only replaced once all of it is
 * there. With `packFormat`, a build in any other is refused
 */
export function stagePack(
  packRoot: string,
  stageDir: string,
  options: { sdkVersion?: string; provenance?: PackIntegrity['provenance']; packFormat?: number } = {},
): PackIntegrity {
  const built = verifiedBuildOf(packRoot, options.packFormat);
  const integrity: PackIntegrity = {
    ...built,
    sdkVersion: options.sdkVersion ?? built.sdkVersion,
    provenance: options.provenance ?? built.provenance,
    files: stagedFileHashes(built),
  };
  fs.mkdirSync(path.dirname(stageDir), { recursive: true });
  const incoming = fs.mkdtempSync(path.join(path.dirname(stageDir), '.apack-stage-'));
  try {
    const dist = path.join(packRoot, 'dist');
    for (const file of Object.keys(integrity.files)) {
      const target = path.join(incoming, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(path.join(dist, file), target);
    }
    fs.writeFileSync(path.join(incoming, PACK_LAYOUT.integrity), JSON.stringify(integrity, null, 2) + '\n');
    // Against the hashes the build was sealed with: a file that changed as it was copied is refused, not sealed again
    verifyPack(incoming);
    replaceDir(incoming, stageDir);
    return integrity;
  } finally {
    fs.rmSync(incoming, { recursive: true, force: true });
  }
}

/** The build in `dir`, without running any of it. Throws for a file that was changed, is missing or doesn't belong, and for anything it says that can't be */
export function readPackBuild(dir: string): PackBuild {
  const build = parseBuild(buildFilesIn(dir));
  assertSettingsDefinitions(build.manifest);
  return { ...build, revision: packBuildRevision(build.integrity) };
}

function readSnapshotFile(dir: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, PACK_LAYOUT.snapshot), 'utf8'));
  } catch {
    throw new Error(`its ${PACK_LAYOUT.snapshot} is missing or can't be read. Install the pack again, or build it again.`);
  }
}

/** Why the app that reads `appFormat` couldn't read the build in `dir`. One in a format of its own is for that app to read */
export function packBuildProblem(
  dir: string,
  appFormat: number = PACK_SNAPSHOT_FORMAT,
): { kind: 'format' | 'unreadable'; message: string } | undefined {
  try {
    const otherFormat = snapshotFormatProblem(readSnapshotFile(dir), appFormat);
    if (otherFormat) return { kind: 'format', message: otherFormat };
    if (appFormat === PACK_SNAPSHOT_FORMAT) readPackBuild(dir);
    return undefined;
  } catch (error) {
    return { kind: 'unreadable', message: errorMessage(error) };
  }
}

export interface PackArchive {
  readonly file: string;
  readonly sha256: string;
  /** `<archive>.sha256`, which an install from a release holds the archive to */
  readonly checksumFile: string;
  /** `<archive>.integrity.json`: what the archive is, for whoever asks before downloading it */
  readonly integrityFile: string;
}

/** Writes the release of the pack staged at `stageDir` into `outDir`: its archive, with everything in the folder `<id>`, and the two files beside it */
export async function createPackArchive(stageDir: string, outDir: string): Promise<PackArchive> {
  const integrity = readPackIntegrity(stageDir);
  fs.mkdirSync(outDir, { recursive: true });
  const called = path.join(outDir, `${integrity.id}-${integrity.version}`);
  const file = `${called}${RELEASE_ENDINGS.archive}`;
  const checksumFile = `${called}${RELEASE_ENDINGS.checksum}`;
  const integrityFile = `${called}${RELEASE_ENDINGS.integrity}`;
  // Reproducible archives: no uid/gid or mtimes
  await tar.create(
    { gzip: true, file, cwd: stageDir, prefix: integrity.id, portable: true, noMtime: true },
    fs.readdirSync(stageDir).sort(),
  );
  const name = path.basename(file);
  fs.writeFileSync(checksumFile, `${sha256File(file)}  ${name}\n`);
  fs.copyFileSync(path.join(stageDir, PACK_LAYOUT.integrity), integrityFile);
  // Read back as whoever gets it reads it: what they can't read is of no use to anybody. It was made here, so its size is no question
  const { sha256 } = await parseRelease(
    { name, archive: fs.readFileSync(file), checksum: fs.readFileSync(checksumFile), integrity: fs.readFileSync(integrityFile) },
    { unpacked: Number.POSITIVE_INFINITY, described: Number.POSITIVE_INFINITY },
  );
  return { file, sha256, checksumFile, integrityFile };
}

/** Fail unless `file` hashes to `expected` — the checksum published with an archive, or one the caller knows. */
export function assertChecksum(file: string, expected: string): void {
  const actual = sha256File(file);
  if (actual !== expected.toLowerCase()) {
    throw new Error(`Checksum mismatch for ${path.basename(file)}: expected ${expected}, got ${actual}`);
  }
}

/** The file types a Unix mode names (`S_IFMT`) that a pack can't hold, in tar's words for them */
const REFUSED_FILE_TYPES: Readonly<Record<number, string>> = {
  0o120000: 'SymbolicLink',
  0o020000: 'CharacterDevice',
  0o060000: 'BlockDevice',
  0o010000: 'FIFO',
  0o140000: 'Socket',
};

/**
 * A zip's entries, from the directory at its end: what each is called, and what its Unix mode says it is, which is how
 * a zip holds a link. Read here rather than asked of the system's unpacker, since each one treats a link its own way.
 */
function readZipEntries(archive: string): ArchiveEntry[] {
  const zip = fs.readFileSync(archive);
  const unreadable = () => new Error(`${path.basename(archive)} isn't a zip file apack can read`);
  // The end record is 22 bytes and a comment of up to 65535, which it gives the length of
  const earliest = Math.max(0, zip.length - 22 - 0xffff);
  let end = zip.length - 22;
  while (end >= earliest && !(zip.readUInt32LE(end) === 0x06054b50 && end + 22 + zip.readUInt16LE(end + 20) === zip.length)) end--;
  if (end < earliest) throw unreadable();
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: count }, () => {
    if (at + 46 > end || zip.readUInt32LE(at) !== 0x02014b50) throw unreadable();
    const [name, extra, comment] = [28, 30, 32].map((field) => zip.readUInt16LE(at + field));
    const mode = zip.readUInt16LE(at + 40);
    const entryPath = zip.toString('utf-8', at + 46, at + 46 + name);
    at += 46 + name + extra + comment;
    return { path: entryPath, refusedType: REFUSED_FILE_TYPES[mode & 0o170000] };
  });
}

/** Refuse a zip holding anything but regular files and folders inside it, before any of it is written */
export function assertZipEntries(archive: string): void {
  _assertArchiveEntries(path.basename(archive), readZipEntries(archive));
}

/**
 * What an archive may come to in bytes that is installed: it is unpacked in memory, so that nothing of one that is refused is
 * written. The shipped pack, the largest there is, comes to 5 MB (2026-12-24)
 */
const MAX_UNPACKED = 1024 ** 3;

/** Unpacks a pack's archive into the folder in `destDir` that it names, and answers that folder. Nothing is written of one that is refused */
export async function extractPackArchive(archive: string, destDir: string, expectedSha256?: string): Promise<string> {
  if (expectedSha256) assertChecksum(archive, expectedSha256);
  const { folder, files } = await unpackArchive(path.basename(archive), fs.readFileSync(archive), MAX_UNPACKED);
  const root = path.join(destDir, folder);
  for (const [file, { bytes, executable }] of files) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { mode: executable ? 0o755 : 0o644 });
  }
  return root;
}

/** A pack's compiled content files, relative to the content directory holding them */
export function packContentFiles(contentDir: string): string[] {
  return fs.existsSync(contentDir) ? listPackFiles(contentDir).sort() : [];
}
