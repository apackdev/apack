// The EARS names and rules of the packs installed in a data dir, read from their builds without running pack code: what a
// tool opening the data dir's database needs to read and write it as the app does
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AppEnvironment } from '@apackdev/sdk/env';
import { _packEARS, type PackManifest } from '@apackdev/sdk/framework';
import { _withSdkIndexes } from '@apackdev/sdk/types';
import type { EngineSchema, RankDeclaration, RelationRules, RowRules } from '@elmdb/ears';
import { installedPackCatalog } from '../packs/catalog.ts';
import { claimProblems } from '../packs/claims.ts';
import { packRecords } from '../packs/installed.ts';
import { packManifestFile, readManifestFile } from '../packs/layout.ts';
import { createRegisteredEars } from '../packs/registered-ears.ts';

/** What opening a database needs from the packs: which names are entity types, and where each type is stored */
export interface DatabaseSchema {
  /** The host's entity types and the packs' */
  getRegisteredEntityTypes(): ReadonlySet<string>;
  /** The packs' relation kinds */
  getRegisteredRelationKinds(): ReadonlySet<string>;
  /** The packs' roles */
  getRegisteredRoles(): ReadonlySet<string>;
  /** What an entity type's rows are held to */
  getRowRules?(type: string): RowRules | undefined;
  /** What a relation kind's edges are held to; none when the kind declares no rule */
  getRelationRules?(kind: string): RelationRules | undefined;
  /** The rank indexes the packs declare, by name */
  getRankIndexes?(): Readonly<Record<string, RankDeclaration>>;
  /** Calls `listener` after the names change — the app's registry, as a pack registers — returning the unsubscribe */
  onRegistrationChanged?(listener: (packId: string) => void): () => void;
}

/**
 * The schema an engine's database is held to, from what `schema` names: each entity type with its row rules and the
 * SDK's indexes, each relation kind with its rules, each role, and each rank index
 */
export function engineSchemaOf(schema: DatabaseSchema): EngineSchema {
  return {
    types: Object.fromEntries([...schema.getRegisteredEntityTypes()].map((type) => [type, _withSdkIndexes(schema.getRowRules?.(type))])),
    relations: Object.fromEntries([...schema.getRegisteredRelationKinds()].map((kind) => [kind, schema.getRelationRules?.(kind) ?? {}])),
    roles: [...schema.getRegisteredRoles()],
    ranks: schema.getRankIndexes?.() ?? {},
  };
}

/** The installed packs' schema, with the names a tool shows and the packs it was read from */
export interface InstalledSchema extends DatabaseSchema {
  /** Entity types by name, the host's and the packs' */
  entities: Record<string, string>;
  /** Relation kinds by name */
  relKinds: Record<string, string>;
  /** Roles by name */
  roles: Record<string, string>;
  /** The packs read: every enabled pack installed in the data dir */
  packs: Array<{ id: string }>;
  /**
   * Why this schema knows no pack's names, or nothing when it read at least one pack.
   *
   * It is a field rather than a log line because a *write* against names the schema lacks stops part way:
   * the engine asks it whether a name is an entity type and refuses one it has never heard of, so a write
   * fails on the first type it lacks, after whatever it wrote before. So `openAppDatabase` refuses a writable
   * open, and only a read degrades.
   *
   * **The condition is "no pack was read", not "the rows are accounted for", and the difference is a hole
   * this does not close.** Rows outlive the pack that declared their types on purpose — uninstalling
   * deletes a pack's directory, not its rows (`AppState.packVersions`) — so a dir with ten packs installed
   * and an eleventh's rows still in it reads as complete here and is not. Closing that needs the entity
   * types present in the data, which only hydration knows; this fires where the whole of a data dir's
   * schema is missing, which is what a failed or absent install of the packs the app ships produces.
   */
  degraded?: string;
  /** Things worth telling the user that are not degradation — a `--schema-from` that turned out unnecessary */
  notes: string[];
  getRowRules(type: string): RowRules | undefined;
  /** What a new row of a type starts with, in the fields that whoever creates it doesn't give */
  getRowDefaults(type: string): Readonly<Record<string, unknown>> | undefined;
  /** The entity type a short code belongs to, from the installed packs' prefixes, as the app answers it */
  entityTypeOfShortCode(code: string): string | undefined;
}

/** The directories and files of a data dir the schema is read from */
export type SchemaContext = Pick<AppEnvironment, 'userDataDir' | 'packsDir' | 'installedPacksFile'>;

/**
 * The packs named by `--schema-from`: a manifest, one pack's folder, or a **folder of packs**, such as a checkout's
 * `packages` or a packaged app's `Resources/app/packages`.
 *
 * Naming a place rather than a list is what lets one flag cover every pack behind it. A folder is tried as one pack
 * first, since that is the narrower reading and a pack's folder never holds packs; only if it is not one are its children
 * read, and a folder holding neither is an error rather than an empty answer, so a path that names nothing is reported
 * instead of quietly adding nothing.
 */
function namedManifests(schemaFrom: string): PackManifest[] {
  if (!fs.existsSync(schemaFrom)) throw new Error(`No pack, folder of packs or manifest at ${schemaFrom}`);
  if (schemaFrom.endsWith('.json')) return [readManifestFile(schemaFrom)];
  const one = packManifestFile(schemaFrom);
  if (one) return [readManifestFile(one)];
  const manifests = fs.readdirSync(schemaFrom, { withFileTypes: true }).flatMap((entry) => {
    const file = entry.isDirectory() || entry.isSymbolicLink() ? packManifestFile(path.join(schemaFrom, entry.name)) : undefined;
    return file ? [readManifestFile(file)] : [];
  });
  if (manifests.length === 0) {
    throw new Error(
      `${schemaFrom} holds no pack: neither it nor any folder in it has an apack.json, which a pack's build writes into its dist folder.`,
    );
  }
  return [...new Map(manifests.map((manifest) => [manifest.id, manifest])).values()];
}

/**
 * The schema of the packs installed in a data dir, as the app registers them: the names and rules in the manifest of
 * every one that is on.
 *
 * **One account of the data dir, which is the packs directory.** Every pack is installed there, the ones
 * the app ships included, so there is no second source to prefer and no dir that holds packs without
 * holding their manifests. The app starts without a pack that it can't read or whose names another has; a tool refuses
 * the data dir then, since a write that names what it doesn't know stops part way.
 *
 * A dir with no packs installed knows only the names the app itself declares, and that is reported as
 * `degraded` rather than passed off as a complete reading of it: the statement is true about what is
 * *installed*, and a caller about to write needs to know it is not true about what is *stored*. See the
 * field, which says what it does and does not cover.
 *
 * `schemaFrom` names packs to read *as well*, for a dir whose rows outlived the packs that declared their
 * types: a manifest, a pack's folder, or a folder of them (see `namedManifests`). It is resolved whether
 * or not it adds anything, so a path that names nothing is an error rather than a flag that quietly did
 * nothing, and one that only names packs already installed is reported in `notes`.
 */
export function readInstalledSchema(context: SchemaContext, options: { schemaFrom?: string } = {}): InstalledSchema {
  const named = options.schemaFrom === undefined ? [] : namedManifests(options.schemaFrom);
  const installed = installedPackCatalog(context.packsDir, packRecords(context.installedPacksFile, { strict: true }))
    .getSnapshot()
    .packs.filter((pack) => pack.enabled);
  const isInstalled = new Set(installed.map(({ manifest }) => manifest.id));
  const added = named.filter(({ id }) => !isInstalled.has(id));
  const alreadyInstalled = named.filter(({ id }) => isInstalled.has(id)).map(({ id }) => id);
  const notes =
    alreadyInstalled.length === 0
      ? []
      : [
          `${context.userDataDir} already has ${alreadyInstalled.join(', ')} installed, so --schema-from `
            + `${options.schemaFrom} added ${added.length === 0 ? 'nothing' : added.map(({ id }) => id).join(', ')}.`,
        ];
  const packs = [...installed, ...added.map((manifest) => ({ manifest, enabled: true }))];
  const [taken] = claimProblems(packs);
  if (taken) throw new Error(`Pack "${taken[0]}": ${taken[1]}`);
  const degraded =
    packs.length === 0
      ? `${context.userDataDir} has no packs installed in ${context.packsDir}, so only apack's own entity `
        + "types are known. Rows still load and are reachable by id, but a query that starts from a pack's "
        + 'entity type cannot be written. Name a pack with --schema-from to read them.'
      : undefined;

  const declared = packs.map(({ manifest }) => ({ ears: _packEARS(manifest) }));
  const { earsNames, ...ears } = createRegisteredEars(
    () => declared,
    (build) => {
      const built = build();
      return () => built;
    },
  );
  return {
    ...ears,
    ...earsNames(),
    packs: packs.map(({ manifest: { id } }) => ({ id })),
    ...(degraded !== undefined && { degraded }),
    notes,
  };
}
