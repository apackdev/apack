// What a build makes of a pack once its `pack.ts` has run.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PACK_FILE } from '@apackdev/pack-format';
import type { EditorLanguage, FilePath, Pack, PackBuildSettings, ScriptDefinition } from '@apackdev/sdk/define';
import { describePack, frontendModulesOf, PackDefinitionError, type HelpDocument, type PackManifest } from '@apackdev/sdk/framework';
import type { PackContent } from '../content-compiler.ts';
import { compileHelp } from '../help.ts';
import type { MachineSource } from '../validate-graphs.ts';
import { definitionProblems, undefinedParts } from './checks.ts';
import { contentOf } from './content.ts';
import { databaseProblems } from './database.ts';
import { typedDoors } from './doors.ts';
import { frontendModules } from './frontend.ts';
import { listPack } from './listing.ts';
import { machinesOf } from './machines.ts';
import { packPath } from './paths.ts';
import { asLoaded, asWritten, atTheEdge, scriptProblems, type SourcePlace } from './scripts.ts';

export interface PackDescription {
  readonly manifest: PackManifest;
  readonly help?: readonly HelpDocument[];
  readonly content: PackContent;
  /** The folder of the pages it ships, from the pack's root */
  readonly documents?: string;
}

/** A language whose types are to be bundled: `entry` is the module that exports them, from the pack's root */
export interface LanguageSource extends Pick<EditorLanguage, 'inline'> {
  readonly entry: string;
}

export interface DescribedPack extends PackDescription {
  readonly machines: readonly MachineSource[];
  /** How its frontend's bundle is to be made */
  readonly build: Pick<PackBuildSettings, 'bundleUi' | 'opaqueDeps'>;
  /** The file of each worker, from the pack's root */
  readonly workers: Readonly<Record<string, string>>;
  /** The languages of its script editors (`dsl`), by name */
  readonly languages: Readonly<Record<string, LanguageSource>>;
  /** Every module generated for it, by path from the pack's root: its typed doors, and what its frontend is entered by */
  readonly generated: Readonly<Record<string, string>>;
  /** What its author should know of, though it can be built */
  readonly warnings: readonly string[];
}

/**
 * Describes the pack at `root` and holds what it says against the files there. Throws what has to change before it can be
 * built: all that is wrong with the definition and its files in one error, and of one that is right what the database
 * wouldn't take. `writtenAt` says where the pack's source has a function of the bundle it was loaded from.
 */
export function describePackSource(
  root: string,
  loaded: Pack,
  writtenAt: (run: ScriptDefinition['run']) => SourcePlace | undefined,
): DescribedPack {
  assertWhole(loaded);
  const pack = withScripts(loaded, (script) => {
    const place = writtenAt(script.run);
    return place ? asWritten(script, place) : script;
  });
  const modules = frontendModulesOf(pack);
  const described = describe(root, pack, definitionProblems(root, pack, modules));
  const { manifest } = described;
  const unstorable = databaseProblems(manifest);
  if (unstorable.length > 0) throw new PackDefinitionError(manifest.id, unstorable);
  const listing = listPack(root);
  const { build: { workers = {}, ...build } = {}, dsl = {} } = pack.definition;
  const fromRoot = (named: FilePath) => packPath(root, pack, named);
  return {
    ...described,
    build,
    workers: mapValues(workers, fromRoot),
    languages: mapValues(dsl, ({ entry, inline }) => ({ entry: fromRoot(entry), inline })),
    machines: machinesOf(root, manifest, modules),
    generated: { ...typedDoors(listing), ...frontendModules(root, manifest, modules) },
    warnings: listing.unlisted.map((id) => `src/features/${id}/feature.ts is no part of the pack: ${PACK_FILE} doesn't list ${id}`),
  };
}

/**
 * Describes the pack that a test imported from the `pack.ts` at `root`. Only a bundle says where a definition is, so the
 * frontend modules it names, which no such test opens, aren't looked for.
 */
export function describeImportedPack(root: string, pack: Pack): PackDescription {
  assertWhole(pack);
  return describe(root, { ...withScripts(pack, asLoaded), file: path.join(root, PACK_FILE) }, []);
}

const withScripts = (pack: Pack, as: (script: ScriptDefinition) => ScriptDefinition): Pack => ({
  ...pack,
  definition: { ...pack.definition, scripts: pack.definition.scripts?.map(as) },
});

const mapValues = <T, U>(of: Readonly<Record<string, T>>, make: (value: T) => U): Record<string, U> =>
  Object.fromEntries(Object.entries(of).map(([name, value]) => [name, make(value)]));

/** Nothing else can read a pack with holes in it */
function assertWhole(pack: Pack): void {
  const holes = undefinedParts(pack);
  if (holes.length > 0) throw new PackDefinitionError(pack.definition.id, holes);
}

function describe(root: string, pack: Pack, problems: readonly string[]): PackDescription {
  const { version, license } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as Record<string, string | undefined>;
  const { help, documents } = pack.definition;
  const folder = help && packPath(root, pack, help);
  // One that isn't there has nothing in it to be wrong: that it has to be is said of every path of the definition
  const compiled = folder !== undefined && fs.existsSync(path.join(root, folder)) ? compileHelp(root, folder, pack.definition) : undefined;
  const described = describePack(pack, { version: version ?? '', license }, [
    ...(version ? [] : ['package.json has to say the version of the pack']),
    ...problems,
    ...(compiled?.problems ?? []),
    ...scriptProblems(pack),
  ]);
  const scripts = described.scripts?.map((script) => ({ ...script, code: atTheEdge(script.code) }));
  const manifest: PackManifest = { ...described, ...(scripts && { scripts }) };
  return {
    manifest,
    ...(compiled && { help: compiled.articles }),
    content: contentOf(root, pack, manifest),
    ...(documents && { documents: packPath(root, pack, documents) }),
  };
}
