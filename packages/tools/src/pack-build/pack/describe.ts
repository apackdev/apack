// What a pack says of itself: its definition, and the version in its `package.json`. Every file of a pack's unit tests begins by
// reading it here, so nothing here loads a compiler. What a build makes of the pack's other files is in `read.ts`.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/host/pack-format';
import type { AnyFeature, Pack, ScriptDefinition } from '@apackdev/sdk/define';
import { describePack, PackDefinitionError, type PackManifest } from '@apackdev/sdk/framework';
import type { PackContent } from '../content-compiler.ts';
import { contentOf } from './content.ts';
import { packPath } from './paths.ts';

export interface PackDescription {
  readonly manifest: PackManifest;
  readonly content: PackContent;
  /** The folder of the pages it ships, from the pack's root */
  readonly documents?: string;
}

/**
 * Describes the pack that a test imported from the `pack.ts` at `root`. What the pack's files have to be for it to be built,
 * its frontend modules, its help and the text of its scripts among them, is for a build to say.
 */
export function describeImportedPack(root: string, pack: Pack): PackDescription {
  assertWhole(pack);
  return describe(root, { ...withScripts(pack, asLoaded), file: path.join(root, PACK_FILE) });
}

/** Describes a pack that is whole. Throws all that is wrong with it in one error, `problems` with the rest */
export function describe(root: string, pack: Pack, problems: readonly string[] = []): PackDescription {
  const { version, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<string, string | undefined>;
  const { documents } = pack.definition;
  const manifest = describePack(pack, { version: version ?? '', license }, [
    ...(version ? [] : ['package.json has to say the version of the pack']),
    ...problems,
  ]);
  return {
    manifest,
    content: contentOf(root, pack, manifest),
    ...(documents && { documents: packPath(root, pack, documents) }),
  };
}

/** What of a feature is named by its author, each name with a value of its own */
const NAMED_PARTS = [
  'entities',
  'relations',
  'ranks',
  'settings',
  'views',
  'commands',
  'services',
  'projections',
  'flowEvents',
  'steps',
  'artifacts',
  'blocks',
] as const satisfies readonly (keyof AnyFeature['definition'])[];

/**
 * The parts of a pack that are undefined where they are listed. Of modules that import each other one runs first, and
 * what it takes from the other isn't there yet: the pack would be built without it and say nothing.
 */
function undefinedParts({ definition }: Pack): string[] {
  const undefinedIn = (at: string, parts: object) =>
    Object.entries(parts).flatMap(([name, value]) => (value === undefined ? [`${at}${name}`] : []));
  const inFeatures = Object.entries<AnyFeature | undefined>(definition.features).flatMap(([id, feature]) => {
    const at = `features.${id}`;
    if (!feature) return [at];
    const named = NAMED_PARTS.flatMap((part) => undefinedIn(`${at}.${part}.`, feature.definition[part] ?? {}));
    return [...undefinedIn(`${at}.`, feature.definition), ...named];
  });
  return [...undefinedIn('', definition), ...inFeatures].map(
    (at) =>
      `${at} is undefined where it is listed. The module it comes from and the one that lists it import each other: move what both use into a third`,
  );
}

/** Nothing else can read a pack with holes in it */
export function assertWhole(pack: Pack): void {
  const holes = undefinedParts(pack);
  if (holes.length > 0) throw new PackDefinitionError(pack.definition.id, holes);
}

export const withScripts = (pack: Pack, as: (script: ScriptDefinition) => ScriptDefinition): Pack => ({
  ...pack,
  definition: { ...pack.definition, scripts: pack.definition.scripts?.map(as) },
});

export const withText = ({ run, ...script }: ScriptDefinition, text: string): ScriptDefinition => ({
  ...script,
  run: Object.assign(run.bind(undefined), { toString: () => text }),
});

/** A script of a pack that vitest loaded, whose loader has a name of its own for `import()` */
const asLoaded = (script: ScriptDefinition): ScriptDefinition =>
  withText(script, script.run.toString().replaceAll('__vite_ssr_dynamic_import__(', 'import('));
