// What a build makes of a pack once its `pack.ts` has run.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/pack-format';
import type { Pack, ScriptDefinition } from '@apackdev/sdk/define';
import { describePack, frontendModulesOf, PackDefinitionError, type FrontendModule } from '@apackdev/sdk/framework';
import type { PackConfig } from '../types.ts';
import { definitionProblems, undefinedParts } from './checks.ts';
import { contentConfig } from './content.ts';
import { databaseProblems } from './database.ts';
import { typedDoors } from './doors.ts';
import { frontendModules } from './frontend.ts';
import { listPack } from './listing.ts';
import { oldManifest, type OldManifest } from './old-manifest.ts';
import { packPath } from './paths.ts';
import { scriptProblems } from './scripts.ts';

export interface PackDescription extends OldManifest {
  /** What is compiled into its content */
  readonly content: PackConfig;
  /** The folder of the pages it ships, from the pack's root */
  readonly documents?: string;
}

export interface DescribedPack extends PackDescription {
  /** Every module generated for it, by path from the pack's root: its typed doors, and what its frontend is entered by */
  readonly generated: Readonly<Record<string, string>>;
  /** What its author should know of, though it can be built */
  readonly warnings: readonly string[];
}

/**
 * Describes the pack at `root` and holds what it says against the files there. Throws everything that has to change
 * before it can be built, in one error.
 */
export function describePackSource(root: string, pack: Pack): DescribedPack {
  assertWhole(pack);
  const modules = frontendModulesOf(pack);
  const described = describe(root, pack, modules, definitionProblems(root, pack, modules));
  const unstorable = databaseProblems(described.manifest.definition!);
  if (unstorable.length > 0) throw new PackDefinitionError(described.manifest.id, unstorable);
  const listing = listPack(root);
  return {
    ...described,
    generated: { ...typedDoors(listing), ...frontendModules(root, described.manifest.definition!, modules) },
    warnings: listing.unlisted.map((id) => `src/features/${id}/feature.ts is no part of the pack: ${PACK_FILE} doesn't list ${id}`),
  };
}

/**
 * Describes the pack that a test imported from the `pack.ts` at `root`. Only a bundle says where a definition is, so its
 * frontend modules, which no such test opens, go by the place that names them.
 */
export function describeImportedPack(root: string, pack: Pack): PackDescription {
  assertWhole(pack);
  const file = path.join(root, PACK_FILE);
  const modules = frontendModulesOf(pack).map((module): FrontendModule => ({ ...module, file, path: `./${module.at.join('/')}` }));
  const definition = { ...pack.definition, scripts: pack.definition.scripts?.map(asWritten) };
  return describe(root, { definition, file }, modules, []);
}

/** A script whose text runs outside vitest's own loader, which has another name for `import()` in all it loads */
function asWritten({ run, ...script }: ScriptDefinition): ScriptDefinition {
  const text = run.toString().replaceAll('__vite_ssr_dynamic_import__(', 'import(');
  return { ...script, run: Object.assign(run.bind(undefined), { toString: () => text }) };
}

/** Nothing else can read a pack with holes in it */
function assertWhole(pack: Pack): void {
  const holes = undefinedParts(pack);
  if (holes.length > 0) throw new PackDefinitionError(pack.definition.id, holes);
}

function describe(root: string, pack: Pack, modules: readonly FrontendModule[], problems: readonly string[]): PackDescription {
  const { version, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<string, string | undefined>;
  const manifest = describePack(pack, { version: version ?? '', license }, [
    ...(version ? [] : ['package.json has to say the version of the pack']),
    ...problems,
    ...scriptProblems(pack),
  ]);
  const { documents } = pack.definition;
  return {
    ...oldManifest(root, pack, manifest, modules),
    content: contentConfig(root, pack, manifest),
    ...(documents && { documents: packPath(root, pack, documents) }),
  };
}
