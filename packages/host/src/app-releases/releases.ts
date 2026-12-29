// The app's own releases on GitHub: which there are, the newest one that a channel and a platform can install, and a file
// of it, checked against the sha256 that is published beside it.
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import semver from 'semver';
import { githubFetch, unreachable } from '../packs/github.ts';
import { PRODUCT_NAMES, type PublishedAppChannel } from './products.ts';

/** Where build-mac.yml, build-windows.yml and build-linux.yml publish the app */
const REPOSITORY = 'apackdev/apack';
const RELEASES = `https://api.github.com/repos/${REPOSITORY}/releases`;

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  /** In bytes */
  size: number;
}

export interface Release {
  tag_name: string;
  draft?: boolean;
  prerelease?: boolean;
  assets: ReleaseAsset[];
}

/** How many releases GitHub lists on a page at most */
const PAGE = 100;

/**
 * Every release, the newest first. The list is public. A token of the environment is sent only where the person ran a
 * command, for the higher rate limit: the app itself asks anonymously, and says nothing of who uses it
 */
export async function listAppReleases({ from = RELEASES, isAnonymous }: { from?: string; isAnonymous: boolean }): Promise<Release[]> {
  const releases: Release[] = [];
  for (let page = 1; ; page++) {
    const listed = (await (await githubFetch(`${from}?per_page=${PAGE}&page=${page}`, { isAnonymous })).json()) as Release[];
    releases.push(...listed);
    if (listed.length < PAGE) return releases;
  }
}

/** The page of a release, with its notes and its files for every platform */
export const releasePage = ({ tag }: Pick<AppRelease, 'tag'>): string =>
  `https://github.com/${REPOSITORY}/releases/tag/${encodeURIComponent(tag)}`;

/** What ends the name of the file that a platform installs from, after the version (`artifactName` in electron-builder.mjs) */
const FILE_ENDS = { darwin: '-mac-arm64.zip', win32: '-win-x64.exe', linux: '-linux-x86_64.AppImage' } as const;
export type AppPlatform = keyof typeof FILE_ENDS;

/** A release as one channel and platform can install it */
export interface AppRelease {
  version: string;
  tag: string;
  file: ReleaseAsset;
  checksum: ReleaseAsset;
}

/**
 * The newest release of a channel whose file for the platform is there with its checksum, or exactly the one of `version`,
 * for which no other is taken. A newer one without them is passed over: each platform's workflow uploads to the release by
 * itself, so one can hold another platform's files first. The page also has releases of other names, from before the app
 * had this one, which the names of their files tell apart
 */
export function pickAppRelease(
  releases: readonly Release[],
  channel: PublishedAppChannel,
  { version, platform = 'darwin' }: { version?: string; platform?: AppPlatform } = {},
): AppRelease | null {
  const start = `${PRODUCT_NAMES[channel].replaceAll(' ', '-')}-`;
  const end = FILE_ENDS[platform];
  // What is between them has to be a version, or production would take the beta's file for its own
  const versionOf = ({ name }: ReleaseAsset) =>
    name.startsWith(start) && name.endsWith(end) ? semver.valid(name.slice(start.length, -end.length)) : null;

  const candidates = releases
    .filter((release) => !release.draft && Boolean(release.prerelease) === (channel === 'beta'))
    .flatMap((release) => {
      const tagged = semver.valid(release.tag_name.replace(/^v/, ''));
      if (tagged === null || (version !== undefined && tagged !== version)) return [];
      return channel === 'beta' || semver.prerelease(tagged) === null ? [{ release, tagged }] : [];
    })
    .sort((a, b) => semver.rcompare(a.tagged, b.tagged));

  for (const { release, tagged } of candidates) {
    // A beta that was built from a production release has that release's version, and not the one of its tag
    const file = release.assets.find((asset) => (channel === 'beta' ? versionOf(asset) !== null : versionOf(asset) === tagged));
    const checksum = file && release.assets.find(({ name }) => name === `${file.name}.sha256`);
    if (checksum) return { version: versionOf(file)!, tag: release.tag_name, file, checksum };
  }
  return null;
}

/** Whether a release is newer than the app of `version` */
export const isNewerRelease = (release: Pick<AppRelease, 'version'>, version: string): boolean => semver.gt(release.version, version);

/** How a file's bytes are had, which a spec does without the network */
export type Download = (url: string, signal?: AbortSignal) => Promise<Readable>;

const httpDownload: Download = async (url, signal) => {
  const response = await fetch(url, { headers: { 'User-Agent': 'apack' }, signal });
  if (!response.ok || !response.body) throw new Error(`The download failed: GitHub answered ${response.status}`);
  return Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);
};

async function readText(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf-8');
}

/**
 * Writes a release's file to `to`, and rejects when it isn't the one that `checksum` says was published. It is hashed as it
 * is written, so nobody is handed the path of a file that nothing has looked at
 */
export async function downloadVerified({
  file,
  checksum,
  to,
  download = httpDownload,
  onProgress,
  signal,
}: Pick<AppRelease, 'file' | 'checksum'> & {
  to: string;
  download?: Download;
  /** Hears how much of the file is there, from 0 to 1 */
  onProgress?: (part: number) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const hash = createHash('sha256');
  let received = 0;
  const hashing = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      hash.update(chunk);
      received += chunk.length;
      onProgress?.(Math.min(received / file.size, 1));
      callback(null, chunk);
    },
  });
  let published: string | undefined;
  try {
    [published] = (await readText(await download(checksum.browser_download_url, signal))).trim().split(/\s+/);
    await pipeline(await download(file.browser_download_url, signal), hashing, fs.createWriteStream(to), { signal });
  } catch (error) {
    // What `fetch` has for no connection, and for one that broke off
    throw error instanceof TypeError ? new Error(unreachable(error), { cause: error }) : error;
  }
  if (hash.digest('hex') !== published) {
    throw new Error(`The download of ${file.name} is damaged: its checksum isn't the one that was published. Try again.`);
  }
}
