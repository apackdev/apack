// A release of a pack: its archive, and the two files `apack pack export` writes beside it for whoever has to know something of
// the archive before downloading it.
import { unpackArchive } from './archive.ts';
import { DESCRIBES_THE_PACK, parseBuild, type DescribedBuild } from './build.ts';
import type { Bytes } from './files.ts';
import { PACK_LAYOUT } from './layout.ts';

/** What the files of a release are called, each after `<id>-<version>` */
export const RELEASE_ENDINGS = {
  /** The pack. A release has one, so whoever installs it need not be told which */
  archive: '.tgz',
  /** The sha256 of the archive, as `shasum -c` takes it */
  checksum: '.tgz.sha256',
  /** The archive's own `integrity.json`: which pack it is, and which apack it needs */
  integrity: '.tgz.integrity.json',
} as const;

/** The checksum in the text of a release's checksum file, or none where it holds something else */
export const checksumIn = (text: string): string | undefined => /^\s*([a-f\d]{64})(?:\s|$)/i.exec(text)?.[1]?.toLowerCase();

/** The files of a release, each as it was downloaded */
export interface ReleaseFiles {
  /** What the archive is called, for whoever is told what is wrong with it */
  readonly name: string;
  readonly archive: Bytes;
  readonly checksum: Bytes;
  readonly integrity: Bytes;
}

/** How much of a release is taken, in bytes. It is read in memory, and may be anybody's */
export interface ReleaseLimits {
  /** What the archive may come to unpacked */
  readonly unpacked: number;
  /**
   * What the files that say something of the pack may come to together. They are parsed, and what comes of that can take ten
   * times as much memory (2026-12-24, with the short pointers of browsers and Workers)
   */
  readonly described: number;
}

/** A pack as it is released: what its build is and says, all of it checked */
export interface PackRelease extends DescribedBuild {
  /** Of the archive, which whoever installs it holds the download to */
  sha256: string;
}

/**
 * The release in these files, read without running any of it. Throws for whatever the app wouldn't install, but for a settings
 * schema that is none: that takes a compiler of schemas.
 */
export async function parseRelease({ name, archive, checksum, integrity }: ReleaseFiles, limits: ReleaseLimits): Promise<PackRelease> {
  const published = checksumIn(new TextDecoder().decode(checksum));
  if (!published) throw new Error(`${name}.sha256 doesn't contain a SHA-256 checksum`);
  const sha256 = await sha256Of(archive);
  if (sha256 !== published) throw new Error(`Checksum mismatch for ${name}: expected ${published}, got ${sha256}`);

  const { hashes, described } = await filesIn(name, archive, limits);
  const build = parseBuild({ hashes, read: (file) => described.get(file) });
  // Asked before a download which apack the pack needs, so it may say nothing else than the pack does
  if ((await sha256Of(integrity)) !== hashes.get(PACK_LAYOUT.integrity)) {
    throw new Error(`${name}.integrity.json isn't the ${PACK_LAYOUT.integrity} in the archive`);
  }
  return { ...build, sha256 };
}

/** The hash of every file in an archive, and what is in those that say something of the pack. The others are let go of */
async function filesIn(name: string, archive: Bytes, limits: ReleaseLimits) {
  const { files } = await unpackArchive(name, archive, limits.unpacked);
  const hashes = new Map<string, string>();
  const described = new Map<string, Bytes>();
  let size = 0;
  for (const [file, { bytes }] of files) {
    hashes.set(file, await sha256Of(bytes));
    if (!DESCRIBES_THE_PACK.has(file)) continue;
    // A copy, since a part of what was unpacked would keep all of it
    described.set(file, bytes.slice());
    size += bytes.length;
  }
  if (size > limits.described)
    throw new Error(`What it says of itself comes to ${size} bytes, and ${limits.described} is the most that is taken`);
  return { hashes, described };
}

async function sha256Of(bytes: Bytes): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
