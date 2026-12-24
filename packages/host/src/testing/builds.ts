// Builds of packs as they lie on disk, for the specs of what reads, loads and installs them: none of them has sources, and
// writing one takes none of the time that a build does.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_SNAPSHOT_FORMAT, type PackSnapshot } from '../pack-format/index.ts';
import { CONTENT_INDEX_FILE, contentFile, type ContentIndex } from '@apackdev/sdk/content';
import * as define from '@apackdev/sdk/define';
import { describePack, hasFrontend, type PackManifest } from '@apackdev/sdk/framework';
import * as machines from '@apackdev/state';
import { PACK_LAYOUT, sealPackBuild } from '../packs/layout.ts';

export interface BuildOptions extends Omit<PackSnapshot, 'format'> {
  /** Its files besides, or in place of, what a build of such a pack has */
  files?: Readonly<Record<string, string>>;
}

/**
 * Writes a build of the pack into `dir`, which is empty or holds another build. Its code throws if anything runs it, so a
 * case about what is read of a pack fails when the pack is run for it.
 */
export function writeBuild(dir: string, manifest: PackManifest, { files = {}, ...snapshot }: BuildOptions = {}): void {
  const mustNotRun = `throw new Error("The code of ${manifest.id} was run");`;
  const index: ContentIndex = {
    version: 1,
    packId: manifest.id,
    entries: Object.keys(manifest.content ?? {}).map((key) => ({ key, count: 0, items: [] })),
  };
  const written: Record<string, string> = {
    [PACK_LAYOUT.runtimeEntry]: mustNotRun,
    ...(hasFrontend(manifest) && { [PACK_LAYOUT.feEntry]: mustNotRun }),
    [PACK_LAYOUT.snapshot]: JSON.stringify({ format: PACK_SNAPSHOT_FORMAT, ...snapshot }),
    [`${PACK_LAYOUT.contentDir}/${CONTENT_INDEX_FILE}`]: JSON.stringify(index),
    ...Object.fromEntries(
      Object.keys(manifest.content ?? {}).map((key) => [`${PACK_LAYOUT.contentDir}/${contentFile(key)}`, '{ "records": [] }']),
    ),
    ...files,
  };
  fs.rmSync(dir, { recursive: true, force: true });
  for (const [file, text] of Object.entries(written)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  sealPackBuild(dir, manifest);
}

/** Seals what is in `dir` again, after a case has changed a file of the build */
export function reseal(dir: string): void {
  sealPackBuild(dir, JSON.parse(fs.readFileSync(path.join(dir, PACK_LAYOUT.manifest), 'utf8')) as PackManifest);
}

/** What the text of a definition may name, besides `state` of `@apackdev/state` */
const HELPERS = ['defineAction', 'defineFeature', 'definePack', 'entity', 'number', 'relation', 'text'] as const satisfies ReadonlyArray<
  keyof typeof define
>;

export interface RunnablePack {
  /** What `definePack` is given, in JavaScript that may use what `HELPERS` has */
  definition: string;
  /** JavaScript that runs before the pack is defined, when its build is loaded and not when it is written */
  prologue?: string;
  version?: string;
}

/** A pack whose code runs: its manifest, and the file of its backend */
export function runnablePack({ definition, prologue = '', version = '1.0.0' }: RunnablePack): {
  manifest: PackManifest;
  files: Record<string, string>;
} {
  const code = `
    const { ${HELPERS.join(', ')} } = require('@apackdev/sdk/define');
    const { state } = require('@apackdev/state');
    exports.default = definePack(${definition});`;
  const evaluated: { default?: define.Pack } = {};
  new Function('require', 'exports', code)((name: string) => (name === '@apackdev/state' ? machines : define), evaluated);
  return { manifest: describePack(evaluated.default!, { version }), files: { [PACK_LAYOUT.runtimeEntry]: `${prologue}\n${code}` } };
}

/** Writes a build whose code runs into the folder of its pack in `packsDir`, and answers that folder */
export function writeRunnableBuild(packsDir: string, { files, dslDefinitions, help, ...pack }: RunnablePack & BuildOptions): string {
  const made = runnablePack(pack);
  const dir = path.join(packsDir, made.manifest.id);
  writeBuild(dir, made.manifest, { dslDefinitions, help, files: { ...made.files, ...files } });
  return dir;
}
