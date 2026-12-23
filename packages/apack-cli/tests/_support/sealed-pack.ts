// A pack whose `dist` is written by hand and sealed as a build seals it, for the specs about what a finished build is used
// for: watching, delivering, reporting on it. Those need a build that is accepted, and none of the time one takes.
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  _declarationRevision,
  CONTENT_INDEX_FILE,
  contentFile,
  PACK_LAYOUT,
  PACK_SNAPSHOT_FORMAT,
  type ContentIndex,
  type PackManifest,
} from '@apackdev/pack-format';
import { packBuildInputsHash, readPackBuildInputs, writePackReceipt } from '@apackdev/host/build/pack-receipt';
import { readPackBuild, sealPackBuild } from '@apackdev/host/packs';
import type { PackEventContracts } from '@apackdev/sdk/framework';
import { write } from './pack-builds.ts';

export interface SealedBuild {
  /** The backend, as text nothing runs */
  readonly runtime?: string;
  /** The frontend of a pack that has a surface, likewise */
  readonly frontend?: string;
  /** What the receipt says the build was told, such as `--dev` */
  readonly options?: readonly string[];
  /** The events its features take and send */
  readonly events?: PackEventContracts;
  /** What it compiled of the content the pack declares, whose records are left out */
  readonly content?: ContentIndex['entries'];
}

/** Writes `dist` as a build of the pack's sources as they are now */
export function sealDist(root: string, { runtime = '', frontend = '', options = [], events, content }: SealedBuild = {}): void {
  const manifest: PackManifest = JSON.parse(fs.readFileSync(path.join(root, 'apack.json'), 'utf8'));
  const dist = path.join(root, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  write(dist, {
    [PACK_LAYOUT.runtimeEntry]: runtime,
    ...(Object.values(manifest.features ?? {}).some(({ surface }) => surface) && { [PACK_LAYOUT.feEntry]: frontend }),
    [PACK_LAYOUT.snapshot]: JSON.stringify({
      format: PACK_SNAPSHOT_FORMAT,
      declarationRevision: _declarationRevision(manifest),
      manifest,
      types: { entities: {}, relKinds: {}, roles: {} },
      entityDestinations: {},
      facades: {},
      ...(events && { eventContracts: events }),
    }),
    ...(content && {
      [`${PACK_LAYOUT.contentDir}/${CONTENT_INDEX_FILE}`]: JSON.stringify({ version: 1, packId: manifest.id, entries: content }),
      ...Object.fromEntries(content.map(({ key }) => [`${PACK_LAYOUT.contentDir}/${contentFile(key)}`, '{}'])),
    }),
  });
  sealPackBuild(dist, manifest);
  writePackReceipt(dist, { inputs: packBuildInputsHash(readPackBuildInputs(root)), options, revision: readPackBuild(dist).revision });
}

/** A pack of `files` at `root`, built */
export function sealedPack(root: string, { files = {}, ...build }: SealedBuild & { files?: Record<string, string> } = {}): string {
  write(root, { 'apack.json': JSON.stringify({ id: 'sealed-pack', name: 'Sealed pack', version: '1.0.0' }), ...files });
  sealDist(root, build);
  return root;
}
