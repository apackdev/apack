// What a built pack says of itself, checked before anything believes it: none of the pack's code is needed for that.
import { _manifestProblems, type HelpDocument, type PackManifest } from '@apackdev/sdk/framework';
import { valid, validRange } from 'semver';
import { z } from 'zod';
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
  help: z
    .array(
      z.strictObject({
        // A path under the pack's help folder, without its extension
        id: text.regex(/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/),
        title: text.min(1),
        body: text,
        features: z.array(text).optional(),
        order: z.number().optional(),
      }),
    )
    .optional(),
  dslDefinitions: z.record(text, text).optional(),
});

/** The manifest in `raw`. Throws, with everything that is wrong with it, where that isn't one */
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

/** The snapshot in `raw`, which comes with this manifest. Throws, with everything that is wrong with it, where that isn't one */
export function parseSnapshot(raw: unknown, manifest: PackManifest): PackSnapshot {
  const snapshot = shaped(SnapshotSchema, raw, PACK_LAYOUT.snapshot);
  const { help, dslDefinitions = {} } = snapshot;
  const languages = Object.keys(manifest.dsl ?? {});
  refuse([
    ...(!!manifest.help === !!help ? [] : [help ? 'It has help articles its manifest says nothing of' : 'Its help articles are missing']),
    ...helpProblems(help ?? [], Object.keys(manifest.features)),
    ...languages.filter((name) => !Object.hasOwn(dslDefinitions, name)).map((name) => `The types of the language "${name}" are missing`),
    ...Object.keys(dslDefinitions)
      .filter((name) => !languages.includes(name))
      .map((name) => `It has the types of a language "${name}" its manifest says nothing of`),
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

function helpProblems(help: readonly HelpDocument[], features: readonly string[]): string[] {
  const ids = help.map(({ id }) => id);
  return [
    ...ids.filter((id, at) => ids.indexOf(id) !== at).map((id) => `It has two help articles "${id}"`),
    ...help.flatMap(({ id, features: about = [] }) =>
      about
        .filter((feature) => !features.includes(feature))
        .map((feature) => `Help article "${id}" is about "${feature}", which is no feature of the pack`),
    ),
  ];
}

/** Why a snapshot is one that this apack can't read, or `readerFormat`'s, when it is of another format */
export interface SnapshotFormatMismatch {
  /** Written by a newer apack than reads it: then an older build of the same pack may still do */
  newer: boolean;
  /** `its snapshot is format 2, written by a newer apack CLI (SDK 0.4.0)` */
  problem: string;
}

/** Asked before anything else is read of a build: what the rest means is for the apack of its format to say */
export function _snapshotFormatMismatch(
  snapshot: unknown,
  readerFormat: number = PACK_SNAPSHOT_FORMAT,
): SnapshotFormatMismatch | undefined {
  const { format, sdkVersion } = (typeof snapshot === 'object' && snapshot !== null ? snapshot : {}) as Record<string, unknown>;
  if (format === readerFormat) return undefined;
  const newer = typeof format === 'number' && format > readerFormat;
  const builtWith = typeof sdkVersion === 'string' && sdkVersion ? ` (SDK ${sdkVersion})` : '';
  return {
    newer,
    problem: `its snapshot is format ${typeof format === 'number' ? format : '(none)'}, written by ${newer ? 'a newer' : 'an older'} apack CLI${builtWith}`,
  };
}
