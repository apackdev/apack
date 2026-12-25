import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DESCRIBES_THE_PACK,
  isSystemFile,
  PACK_LAYOUT,
  PACK_LAYOUT_VERSION,
  UNLISTED_FILES,
  verifyBuild,
  type BuildFiles,
  type PackIntegrity,
} from '@apackdev/pack-format';

function sha256(content: string | Buffer): string {
  return crypto.hash('sha256', content, 'hex');
}

/** The receipt's content identity, shared by admission and revisioned asset delivery. */
export function packBuildRevision(integrity: PackIntegrity): string {
  const files = Object.entries(integrity.files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return sha256(JSON.stringify({ formatVersion: integrity.formatVersion, files }));
}

/** Serve exactly the requested accepted bytes; never renew a receipt or return a path to read later. */
export function readPackAsset(dir: string, packId: string, revision: string, file: string): Buffer {
  if (
    !/^[a-f0-9]{64}$/.test(revision)
    || !file
    || file.includes('\\')
    || file.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('Invalid pack asset request');
  if (fs.lstatSync(dir).isSymbolicLink() || !fs.lstatSync(path.join(dir, PACK_LAYOUT.integrity)).isFile())
    throw new Error('Pack asset receipt is not a regular installed file');
  const integrity = readPackIntegrity(dir);
  if (
    !integrity
    || integrity.id !== packId
    || typeof integrity.formatVersion !== 'number'
    || !Number.isFinite(integrity.formatVersion)
    || integrity.formatVersion !== PACK_LAYOUT_VERSION
    || !integrity.files
    || typeof integrity.files !== 'object'
    || Array.isArray(integrity.files)
    || packBuildRevision(integrity) !== revision
  )
    throw new Error(`Pack "${packId}" build changed; reload its frontend`);
  const expected = Object.hasOwn(integrity.files, file) && !isSystemFile(path.posix.basename(file)) ? integrity.files[file] : undefined;
  if (!expected || !/^[a-f0-9]{64}$/.test(expected)) throw new Error(`Pack "${packId}" does not declare asset "${file}"`);
  const root = fs.realpathSync(dir);
  const target = path.join(root, file);
  if (fs.realpathSync(path.dirname(target)) !== path.dirname(target)) throw new Error('Pack asset path contains a symbolic link');
  if (!fs.lstatSync(target).isFile()) throw new Error('Pack asset is not a regular file');
  const fd = fs.openSync(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error('Pack asset is not a regular file');
    const bytes = fs.readFileSync(fd);
    if (sha256(bytes) !== expected) throw new Error(`Pack "${packId}" asset "${file}" changed; rebuild and reinstall the complete pack`);
    return bytes;
  } finally {
    fs.closeSync(fd);
  }
}

export function readPackIntegrity(dir: string): PackIntegrity {
  const integrityPath = path.join(dir, PACK_LAYOUT.integrity);
  if (!fs.existsSync(integrityPath)) throw new Error(`There's no built pack in ${dir}: it has no ${PACK_LAYOUT.integrity}`);
  return JSON.parse(fs.readFileSync(integrityPath, 'utf-8'));
}

export function sha256File(filePath: string): string {
  return sha256(fs.readFileSync(filePath));
}

/** The files a pack directory holds, leaving out what the system wrote there: a receipt never lists one, nor is one served */
export function listPackFiles(dir: string, base = dir, rejectLinks = false): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      if (rejectLinks) throw new Error(`Pack contains a symbolic link: ${path.relative(base, full)}`);
      continue;
    }
    if (entry.isDirectory()) out.push(...listPackFiles(full, base, rejectLinks));
    else if (!entry.isFile() || !isSystemFile(entry.name)) {
      if (rejectLinks && !entry.isFile()) throw new Error(`Pack contains a nonregular file: ${path.relative(base, full)}`);
      out.push(path.relative(base, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

/** The files a pack layout holds and their hashes, which is what `integrity.json` records */
export function packFileHashes(layoutDir: string): Record<string, string> {
  return Object.fromEntries(
    listPackFiles(layoutDir)
      .filter((rel) => !UNLISTED_FILES.has(rel))
      .map((rel) => [rel, sha256File(path.join(layoutDir, rel))]),
  );
}

/** What the build in `dir` is, once each of its files is the one it was sealed with */
export function verifyPack(dir: string): PackIntegrity {
  return verifyBuild(buildFilesIn(dir));
}

/** The files of the build in `dir`, each read once. What describes the pack is kept, so nobody reads it from a disk that may have changed since */
export function buildFilesIn(dir: string): BuildFiles {
  const integrity = fs.lstatSync(path.join(dir, PACK_LAYOUT.integrity), { throwIfNoEntry: false });
  if (!integrity) throw new Error(`There's no built pack in ${dir}: it has no ${PACK_LAYOUT.integrity}. Build the pack again.`);
  if (integrity.isSymbolicLink()) throw new Error(`${PACK_LAYOUT.integrity} must be a file, not a symbolic link`);
  if (!integrity.isFile()) throw new Error(`${PACK_LAYOUT.integrity} must be a regular file`);
  const hashes = new Map<string, string>();
  const kept = new Map<string, Buffer>();
  // What the files have to be is read before them, so that of a build which is replaced meanwhile nothing is taken
  for (const file of new Set([PACK_LAYOUT.integrity, ...listPackFiles(dir, dir, true)])) {
    const bytes = fs.readFileSync(path.join(dir, file));
    hashes.set(file, sha256(bytes));
    if (DESCRIBES_THE_PACK.has(file)) kept.set(file, bytes);
  }
  return { hashes, read: (file) => kept.get(file) };
}
