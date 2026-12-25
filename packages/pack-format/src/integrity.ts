// `integrity.json`: what a build is, and the sha256 of each of its files. A build is taken as it was sealed or not at all, so
// whoever has its files holds them to it before anything else is read of them.
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { PACK_LAYOUT, PACK_LAYOUT_VERSION } from './layout.ts';
import { jsonIn, type BuildFiles } from './files.ts';

export interface PackIntegrity {
  /** The layout its files are in (`PACK_LAYOUT_VERSION`) */
  formatVersion: number;
  id: string;
  version: string;
  hostVersion?: string;
  sdkVersion?: string;
  /** Where its source is, for a pack that was archived from a repository */
  provenance?: { repo?: string; commit?: string };
  /** The sha256 of every file but the unlisted ones, by its path in the pack */
  files: Record<string, string>;
}

/** What `integrity.json` doesn't list: itself, and the receipt, which names what it says */
export const UNLISTED_FILES: ReadonlySet<string> = new Set([PACK_LAYOUT.integrity, PACK_LAYOUT.receipt]);

/**
 * What the build of these files is, once each of them is known to be the one it was sealed with. Throws with every file that
 * was changed, is missing or doesn't belong. Of what the pack says of itself it reads no more than which pack it is, so it
 * answers for a build in the format of another apack too.
 */
export function verifyBuild(files: BuildFiles): PackIntegrity {
  const integrity = parseIntegrity(jsonIn(files, PACK_LAYOUT.integrity));
  const problems = fileProblems(integrity, files.hashes);
  if (problems.length > 0) {
    throw new Error(`Pack ${integrity.id}@${integrity.version} failed verification:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  const manifest = jsonIn(files, PACK_LAYOUT.manifest);
  const other = (['id', 'version', 'hostVersion'] as const).find(
    (field) => integrity[field] !== (isPlainObject(manifest) ? manifest[field] : undefined),
  );
  if (other) {
    throw new Error(`The ${other} in integrity.json isn't the one in the pack's manifest. Build the pack again, then install it.`);
  }
  return integrity;
}

function parseIntegrity(raw: unknown): PackIntegrity {
  if (!isIntegrity(raw)) throw new Error('Invalid integrity.json: expected layout version, pack id/version and file checksums');
  if (raw.formatVersion !== PACK_LAYOUT_VERSION) {
    throw new Error(
      `Pack ${raw.id} is in format ${raw.formatVersion}, and this version of apack reads format ${PACK_LAYOUT_VERSION}. Update apack, or build the pack again.`,
    );
  }
  return raw;
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isName = (value: unknown): value is string => isText(value) && value !== '';
const maybeText = (value: unknown): value is string | undefined => value === undefined || isText(value);

const isIntegrity = (raw: unknown): raw is PackIntegrity =>
  isPlainObject(raw)
  && Number.isFinite(raw.formatVersion)
  && isName(raw.id)
  && isName(raw.version)
  && maybeText(raw.hostVersion)
  && maybeText(raw.sdkVersion)
  && (raw.provenance === undefined || (isPlainObject(raw.provenance) && [raw.provenance.repo, raw.provenance.commit].every(maybeText)))
  && isPlainObject(raw.files);

/** Whether a build can have a file at `path` that its integrity lists: one inside it, written as this format writes paths */
const isListedPath = (path: string): boolean =>
  !path.includes('\\') && path.split('/').every((part) => part !== '' && part !== '.' && part !== '..') && !UNLISTED_FILES.has(path);

function fileProblems({ files }: PackIntegrity, hashes: ReadonlyMap<string, string>): string[] {
  const listed = Object.entries(files).flatMap(([file, expected]) => {
    if (!isListedPath(file) || !isText(expected) || !/^[a-f0-9]{64}$/.test(expected)) return [`invalid checksum entry ${file}`];
    const actual = hashes.get(file);
    if (actual === undefined) return [`missing ${file}`];
    return actual === expected ? [] : [`checksum mismatch ${file}`];
  });
  const others = [...hashes.keys()].filter((file) => !UNLISTED_FILES.has(file) && !Object.hasOwn(files, file));
  return [...listed, ...others.map((file) => `unexpected ${file}`)];
}
