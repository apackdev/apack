// What a build says of its pack, read without running any of it: every file is the one it was sealed with, and what one of them
// says of another is so.
import {
  _parseContentIndex,
  CONTENT_INDEX_FILE,
  contentFile,
  hasFrontend,
  type ContentIndex,
  type PackManifest,
} from '@apackdev/sdk/framework';
import { jsonIn, type BuildFiles } from './files.ts';
import { verifyBuild, type PackIntegrity } from './integrity.ts';
import { PACK_LAYOUT } from './layout.ts';
import { parseManifest, parseSnapshot, snapshotFormatProblem, type PackSnapshot } from './read.ts';

export interface DescribedBuild {
  manifest: PackManifest;
  snapshot: PackSnapshot;
  integrity: PackIntegrity;
  /** What it has of compiled content, for a pack that ships any */
  content?: ContentIndex;
}

const CONTENT_INDEX = `${PACK_LAYOUT.contentDir}/${CONTENT_INDEX_FILE}`;

/** What of a build is read, rather than run, served or applied */
export const DESCRIBES_THE_PACK: ReadonlySet<string> = new Set([
  PACK_LAYOUT.integrity,
  PACK_LAYOUT.manifest,
  PACK_LAYOUT.snapshot,
  CONTENT_INDEX,
]);

/**
 * What the build of these files is, and all it says of its pack. Throws for a file that was changed, is missing or doesn't
 * belong, for a build in the format of another apack, and for anything it says that can't be. Whether each settings schema is
 * one is for whoever compiles schemas to say.
 */
export function parseBuild(files: BuildFiles): DescribedBuild {
  const integrity = verifyBuild(files);
  const raw = jsonIn(files, PACK_LAYOUT.snapshot);
  // First: what the rest means is for the apack of its format to say
  const otherFormat = snapshotFormatProblem(raw);
  if (otherFormat) throw new Error(otherFormat);
  const manifest = parseManifest(jsonIn(files, PACK_LAYOUT.manifest));
  const snapshot = parseSnapshot(raw, manifest);
  for (const file of filesOf(manifest)) {
    if (!Object.hasOwn(integrity.files, file)) {
      throw new Error(`Pack "${manifest.id}" has no ${file}, although its manifest names it: build it again with "apack pack build"`);
    }
  }
  const kinds = Object.keys(manifest.content ?? {});
  if (kinds.length === 0) return { manifest, snapshot, integrity };
  return { manifest, snapshot, integrity, content: contentIndexOf(manifest.id, kinds, jsonIn(files, CONTENT_INDEX)) };
}

/** The files a build has to have for what its manifest says */
const filesOf = (manifest: PackManifest): string[] => [
  PACK_LAYOUT.runtimeEntry,
  ...(hasFrontend(manifest) ? [PACK_LAYOUT.feEntry] : []),
  ...Object.keys(manifest.content ?? {}).map((kind) => `${PACK_LAYOUT.contentDir}/${contentFile(kind)}`),
];

function contentIndexOf(packId: string, declared: readonly string[], raw: unknown): ContentIndex {
  const index = _parseContentIndex(raw);
  if (index.packId !== packId) throw new Error(`Its content belongs to the pack "${index.packId}", not to "${packId}"`);
  const compiled = index.entries.map(({ key }) => key);
  const missing = declared.filter((key) => !compiled.includes(key));
  if (missing.length > 0) throw new Error(`Its content was compiled without ${missing.join(', ')}: build the pack again`);
  const extra = compiled.filter((key) => !declared.includes(key));
  if (extra.length > 0) throw new Error(`It has compiled content that isn't in its manifest: ${extra.join(', ')}`);
  return index;
}
