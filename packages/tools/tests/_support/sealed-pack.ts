// A pack with the build of its sources beside them, for the specs about what a finished build is used for: watching,
// delivering, reporting on it. Those need a build that is accepted, and none of the time one takes.
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { packBuildInputsHash, readPackBuildInputs, writePackReceipt } from '@apackdev/host/build/pack-receipt';
import { readPackBuild } from '@apackdev/host/packs';
import { writeBuild } from '@apackdev/host/testing/builds';
import type { PackManifest } from '@apackdev/sdk/framework';
import { write } from './pack-builds.ts';

export interface SealedBuild {
  readonly manifest?: PackManifest;
  /** The files of `dist` a case turns on */
  readonly built?: Readonly<Record<string, string>>;
  /** What the receipt says the build was told, such as `--dev` */
  readonly options?: readonly string[];
}

export const SEALED: PackManifest = { id: 'sealed-pack', name: 'Sealed pack', version: '1.0.0', features: {} };

/** Writes the `dist` of the pack at `root` as a build of its sources as they are now */
export function sealDist(root: string, { manifest = SEALED, built, options = [] }: SealedBuild = {}): void {
  const dist = path.join(root, 'dist');
  writeBuild(dist, manifest, { files: built });
  writePackReceipt(dist, { inputs: packBuildInputsHash(readPackBuildInputs(root)), options, revision: readPackBuild(dist).revision });
}

/** A pack of `files` at `root`, built. Its `pack.ts` is there to be read as text and doesn't run */
export function sealedPack(root: string, { files = {}, ...build }: SealedBuild & { files?: Record<string, string> } = {}): string {
  write(root, { [PACK_FILE]: '', 'package.json': '{ "type": "module" }', ...files });
  sealDist(root, build);
  return root;
}
