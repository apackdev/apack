// What a build makes of a pack once its `pack.ts` has run.
import { PACK_FILE } from '@apackdev/host/pack-format';
import type { EditorLanguage, FilePath, Pack, PackBuildSettings, ScriptDefinition } from '@apackdev/sdk/define';
import { frontendModulesOf, PackDefinitionError, type HelpDocument, type PackManifest } from '@apackdev/sdk/framework';
import { compileHelp } from '../help.ts';
import type { MachineSource } from '../validate-graphs.ts';
import { definitionProblems } from './checks.ts';
import { databaseProblems } from './database.ts';
import { assertWhole, describe, withScripts, type PackDescription } from './describe.ts';
import { typedDoors } from './doors.ts';
import { frontendModules } from './frontend.ts';
import { listPack } from './listing.ts';
import { machinesOf } from './machines.ts';
import { packPath } from './paths.ts';
import { asWritten, atTheEdge, scriptProblems, type SourcePlace } from './scripts.ts';

/** A language whose types are to be bundled: `entry` is the module that exports them, from the pack's root */
export interface LanguageSource extends Pick<EditorLanguage, 'inline'> {
  readonly entry: string;
}

export interface DescribedPack extends PackDescription {
  readonly help?: readonly HelpDocument[];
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
  const fromRoot = (named: FilePath) => packPath(root, pack, named);
  const modules = frontendModulesOf(pack);
  const help = pack.definition.help && compileHelp(root, fromRoot(pack.definition.help), pack.definition);
  const described = describe(root, pack, [...definitionProblems(root, pack, modules), ...(help?.problems ?? []), ...scriptProblems(pack)]);
  const scripts = described.manifest.scripts?.map((script) => ({ ...script, code: atTheEdge(script.code) }));
  const manifest: PackManifest = { ...described.manifest, ...(scripts && { scripts }) };
  const unstorable = databaseProblems(manifest);
  if (unstorable.length > 0) throw new PackDefinitionError(manifest.id, unstorable);
  const listing = listPack(root);
  const { build: { workers = {}, ...build } = {}, dsl = {} } = pack.definition;
  return {
    ...described,
    manifest,
    ...(help && { help: help.articles }),
    build,
    workers: mapValues(workers, fromRoot),
    languages: mapValues(dsl, ({ entry, inline }) => ({ entry: fromRoot(entry), inline })),
    machines: machinesOf(root, manifest, modules),
    generated: { ...typedDoors(listing), ...frontendModules(root, manifest, modules) },
    warnings: listing.unlisted.map((id) => `src/features/${id}/feature.ts is no part of the pack: ${PACK_FILE} doesn't list ${id}`),
  };
}

const mapValues = <T, U>(of: Readonly<Record<string, T>>, make: (value: T) => U): Record<string, U> =>
  Object.fromEntries(Object.entries(of).map(([name, value]) => [name, make(value)]));
