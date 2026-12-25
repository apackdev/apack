// What a built pack says of itself, checked before anything believes it: none of the pack's code is needed for that.
import { _manifestProblems, type HelpDocument, type PackManifest } from '@apackdev/sdk/framework';
import { isPlainObject } from '@apackdev/sdk/utils/pure';
import { valid, validRange } from 'semver';
import { z } from 'zod';
import { byName, listOf } from './collections.ts';
import { PACK_LAYOUT } from './layout.ts';
import { ManifestSchema } from './manifest-schema.ts';
import { _namingRefusedValue } from './refused-value.ts';

/**
 * The format of a build, which its snapshot states: what its manifest and its snapshot may say, and what that means. The
 * app reads no other.
 */
export const PACK_SNAPSHOT_FORMAT = 1;

/** `snapshot.json` of a build: what there is to read of the pack without running it, beside its manifest */
export interface PackSnapshot {
  readonly format: number;
  /** The apack that built it, for whoever is told that it can't be read */
  readonly sdkVersion?: string;
  readonly help?: readonly HelpDocument[];
  /** What scripts in each language of the manifest's `dsl` may name: its types, as text */
  readonly dslDefinitions?: Readonly<Record<string, string>>;
}

const text = z.string();
const SnapshotSchema: z.ZodType<PackSnapshot> = z.strictObject({
  format: z.number(),
  sdkVersion: text.optional(),
  help: listOf(
    z.strictObject({
      // A path under the pack's help folder, without its extension
      id: text.regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/),
      title: text.min(1),
      body: text,
      features: listOf(text).optional(),
      order: z.number().optional(),
    }),
  ).optional(),
  dslDefinitions: byName(text).optional(),
});

/** The manifest in `raw`. Throws, with what is wrong with it, where that isn't one */
export function parseManifest(raw: unknown): PackManifest {
  const manifest = shaped(ManifestSchema, raw, PACK_LAYOUT.manifest);
  const { version, hostVersion } = manifest;
  refuse([
    // Not `valid(version) === null`: that takes " v1.2" too, and versions are compared as they are written
    ...(valid(version) === version ? [] : [`Its version "${version}" isn't one, as 1.2.0 is`]),
    ...(hostVersion === undefined || validRange(hostVersion)
      ? []
      : [`Its hostVersion "${hostVersion}" is no range of versions, as >=1.2.0 is`]),
    ..._manifestProblems(manifest),
  ]);
  return manifest;
}

/** The snapshot in `raw`, which comes with this manifest. Throws, with what is wrong with it, where that isn't one */
export function parseSnapshot(raw: unknown, manifest: PackManifest): PackSnapshot {
  const snapshot = shaped(SnapshotSchema, raw, PACK_LAYOUT.snapshot);
  const { help, dslDefinitions = {} } = snapshot;
  const { dsl: languages = {} } = manifest;
  refuse([
    ...(!!manifest.help === !!help ? [] : [help ? 'It has help articles its manifest says nothing of' : 'Its help articles are missing']),
    ...helpProblems(help ?? [], manifest),
    ...namesNotIn(dslDefinitions, languages).map((name) => `The types of the language "${name}" are missing`),
    ...namesNotIn(languages, dslDefinitions).map((name) => `It has the types of a language "${name}" its manifest says nothing of`),
  ]);
  return snapshot;
}

/** `raw` as `schema` has it. Throws with each issue at its place in the file */
function shaped<T>(schema: z.ZodType<T>, raw: unknown, file: string): T {
  const result = schema.safeParse(raw, { error: _namingRefusedValue });
  if (result.success) return result.data;
  throw new Error(
    result.error.issues.map(({ path, message }) => `${[file, path.map(String).join('.')].join(' ').trim()}: ${message}`).join('; '),
  );
}

function refuse(problems: readonly string[]): void {
  if (problems.length > 0) throw new Error(problems.join('; '));
}

/** What `named` has a name for and `known` hasn't */
const namesNotIn = (known: object, named: object): string[] => Object.keys(named).filter((name) => !Object.hasOwn(known, name));

function helpProblems(help: readonly HelpDocument[], { features }: PackManifest): string[] {
  const ids = new Set<string>();
  return help.flatMap(({ id, features: about = [] }) => {
    const isTwice = ids.has(id);
    ids.add(id);
    return [
      ...(isTwice ? [`It has two help articles "${id}"`] : []),
      ...about
        .filter((feature) => !Object.hasOwn(features, feature))
        .map((feature) => `Help article "${id}" is about "${feature}", which is no feature of the pack`),
    ];
  });
}

/**
 * Why an apack that reads `readerFormat` can't read the build this snapshot is of, and what to do then, where it is of another
 * format. Asked before anything else is read of a build: what the rest means is for the apack of its format to say
 */
export function snapshotFormatProblem(snapshot: unknown, readerFormat: number = PACK_SNAPSHOT_FORMAT): string | undefined {
  const { format, sdkVersion } = isPlainObject(snapshot) ? snapshot : {};
  if (format === readerFormat) return undefined;
  const written = [typeof format === 'number' ? `format ${format}` : 'no format', ...(sdkVersion ? [`SDK ${String(sdkVersion)}`] : [])];
  const [age, remedy] =
    typeof format === 'number' && format > readerFormat
      ? ['a newer', 'Update apack to use it.']
      : ['an older', 'Install a newer version of the pack, or build it again.'];
  return `it was built with ${age} version of apack (${written.join(', ')}), and this version reads format ${readerFormat}. ${remedy}`;
}
