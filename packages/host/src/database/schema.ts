// What the app's database is held to: the entities and relations of the host and of every pack, from the packs that run or,
// for a tool that opens a data dir, from the manifests of those installed in it, which takes none of their code.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EarsEngine, FieldDefinition, Schema, TypeDefinition } from '@elmdb/ears';
import type { DataRules, RowFacts } from '@apackdev/sdk/ears';
import type { AppEnvironment } from '@apackdev/sdk/utils';
import { _packEARS, type PackManifest } from '@apackdev/sdk/framework';
import { _engineSchema } from '@apackdev/sdk/runtime/internals';
import { installedPackCatalog } from '../packs/catalog.ts';
import { claimProblems } from '../packs/claims.ts';
import { packRecords } from '../packs/installed.ts';
import { packManifestFile, readManifestFile } from '../packs/layout.ts';
import { createRegisteredEars, type RegisteredEars } from '../packs/registered-ears.ts';

/** What a store's data is made of */
export interface DataSchema {
  dataRules(): DataRules;
  readonly rowFacts: RowFacts;
  /** Has `hold` called each time the rules change. When it throws, they don't, and whoever changed them hears why. Returns what ends it */
  holdData?(hold: () => void): () => void;
}

const KINDS: Partial<Record<FieldDefinition['type'], string>> = {
  string: 'text',
  boolean: 'true or false',
  any: 'any value',
};
const wordsFor = (field: FieldDefinition): string => {
  if (field.type === 'enum') return `one of ${field.values.map((value) => `"${value}"`).join(', ')}`;
  if (field.type === 'list') return `a list of ${wordsFor(field.of)}`;
  return KINDS[field.type] ?? `a ${field.type}`;
};

const isSameKind = (a: FieldDefinition, b: FieldDefinition): boolean =>
  a.type === 'list' && b.type === 'list' ? isSameKind(a.of, b.of) : a.type === b.type;

/** `next`, which takes what `held` took too: rows may have a value that is no option any more */
function widened<F extends FieldDefinition>(next: F, held: FieldDefinition): F {
  if (next.type === 'list' && held.type === 'list') return { ...next, of: widened(next.of, held.of) };
  if (next.type !== 'enum' || held.type !== 'enum') return next;
  return { ...next, values: [...new Set([...next.values, ...held.values])] };
}

/** A type without `fields`, nor the indexes over them */
const without = (type: TypeDefinition, fields: ReadonlySet<string>): TypeDefinition => ({
  ...type,
  fields: Object.fromEntries(Object.entries(type.fields ?? {}).filter(([name]) => !fields.has(name))),
  indexes: Object.fromEntries(
    Object.entries(type.indexes ?? {}).filter(
      ([, index]) => !('fields' in index) || !index.fields.some((field) => fields.has(typeof field === 'string' ? field : field[0])),
    ),
  ),
});

/**
 * Holds the database to `rules`, beside what it is held to already of entities and relations that these don't name: a pack
 * that is gone has its rows still. A field that isn't declared any more keeps what rows hold in it, and one that is new is
 * absent in the rows there are.
 *
 * A field that is now of another kind is refused while a row holds anything in it, since the database would put that aside
 * where no query finds it.
 */
export function holdToRules(engine: EarsEngine, rules: DataRules): void {
  const held = engine.admin.getSchema();
  const next = _engineSchema(rules);
  const types: Record<string, TypeDefinition> = {};
  const changedKind = new Map<string, ReadonlySet<string>>();
  for (const [type, definition] of Object.entries(next.types ?? {})) {
    const before = held.types?.[type]?.fields ?? {};
    const fields = Object.entries(definition.fields ?? {});
    const changed = fields.filter(([name, field]) => before[name] && !isSameKind(field, before[name]!));
    for (const [name, field] of changed) {
      const holds = engine.query.of(type, { includeTrashed: true }).where(name, { isPresent: true });
      if (!holds.exists()) continue;
      throw new Error(
        `The field "${name}" of ${type} is ${wordsFor(field)} now, and its rows hold ${wordsFor(before[name]!)} in it. `
          + 'Give the field another name, and move what the old one holds in a migration.',
      );
    }
    if (changed.length > 0) changedKind.set(type, new Set(changed.map(([name]) => name)));
    types[type] = {
      ...definition,
      fields: Object.fromEntries(fields.map(([name, field]) => [name, before[name] ? widened(field, before[name]!) : field])),
    };
  }
  const hold = (own: Schema['types']) =>
    engine.admin.setSchema({ types: { ...held.types, ...own }, relations: { ...held.relations, ...next.relations } });
  // The database takes a field of another kind once the one before is out of the schema
  if (changedKind.size > 0) {
    hold(Object.fromEntries(Object.entries(types).map(([type, own]) => [type, without(own, changedKind.get(type) ?? new Set())])));
  }
  hold(types);
}

/** The installed packs' schema, with the names a tool shows and the packs it was read from */
export interface InstalledSchema extends DataSchema, Pick<RegisteredEars, 'earsNames'> {
  /** The packs read: every enabled pack installed in the data dir */
  packs: Array<{ id: string }>;
  /**
   * Why this schema knows no pack's names, or nothing when it read at least one pack.
   *
   * It is a field rather than a log line because a *write* against names the schema lacks stops part way, or is held to
   * nothing its pack declares: so `openAppDatabase` refuses a writable open, and only a read degrades.
   *
   * **The condition is "no pack was read", not "the rows are accounted for", and the difference is a hole
   * this does not close.** Rows outlive the pack that declared their types on purpose — uninstalling
   * deletes a pack's directory, not its rows (`AppState.packVersions`) — so a dir with ten packs installed
   * and an eleventh's rows still in it reads as complete here and is not. This fires where the whole of a data dir's
   * schema is missing, which is what a failed or absent install of the packs the app ships produces.
   */
  degraded?: string;
  /** Things worth telling the user that are not degradation — a `--schema-from` that turned out unnecessary */
  notes: string[];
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
  const registered = createRegisteredEars(
    () => declared,
    (build) => {
      const built = build();
      return () => built;
    },
  );
  return {
    ...registered,
    packs: packs.map(({ manifest: { id } }) => ({ id })),
    ...(degraded !== undefined && { degraded }),
    notes,
  };
}
