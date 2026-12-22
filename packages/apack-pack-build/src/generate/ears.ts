/**
 * `ears.ts`: the pack's entity shapes, and the typed queries and writes over them.
 */
import type { PackTypeManifest } from '@apackdev/pack-format';
import { _FIELD_NAME_PATTERN, _packEntities, _packShortCodes } from '@apackdev/sdk/framework';
import type { RowRules } from '@elmdb/ears';
import { dataLiteral } from '../code-literals.ts';
import { TYPE_MODULE_EXTENSIONS } from '../source-module.ts';
import { SDK_SHAPED_ENTITIES } from '@apackdev/sdk/types';
import { createModuleExports, type ModuleExports } from '../module-exports.ts';
import { resolve } from 'path';
import { emitEARS, mergeRegistries } from './registry.ts';
import { depTypeImports, exportTarget, moduleReader } from './targets.ts';
import { stepNodeTypes } from './services.ts';
import { toImportPath } from './output.ts';
import type { GenerationContext } from './context.ts';

// The generated PackShapes, EntityName and Node override are part of the typed EARS contract
// (packages/apack-sdk/TYPED-EARS.md)
export function packRegistry(context: GenerationContext) {
  const { depSnapshots, manifest } = context;
  let depTypes = context.depTypes;
  if (!depTypes) {
    depTypes = new Map<string, PackTypeManifest>();
    for (const [id, snap] of depSnapshots) depTypes.set(id, snap.types);
  }
  const depProvenance = new Map([...depSnapshots].map(([id, snap]) => [id, snap.provenance ?? {}] as const));
  return mergeRegistries(manifest.id, manifest, depTypes, depProvenance);
}

/** This pack's `#generated/ears`; `checkShapes: false` for the copy the module reader reads, which checks them itself */
export function generateEars(context: GenerationContext, checkShapes = true): string {
  const { manifest } = context;
  const registry = packRegistry(context);
  const { imports: shapeImports, entries: shapeEntries } = entityShapeEntries(context, checkShapes);
  const depShapes = depTypeImports(context, 'PackEntityShapes');
  // The type names rows carry (the values; apack.json requires each key to equal its value)
  const entityNames = [...registry.entities.values()].map(({ value }) => `'${value}'`);
  const ownNodes = stepNodeTypes(context).length > 0;
  // Each dependency's facade names its step node types (never when it defines none)
  const depNodes = depTypeImports(context, 'PackStepNodes');
  const packNodes = [ownNodes ? 'NodeEntity' : 'never', ...depNodes.aliases].join(' | ');
  return `${emitEARS(manifest.id, registry)}
// ── Typed EARS helpers ──────────────────────────────────────────
// The query helpers typed against this pack's entity shapes (its own and its
// dependencies'), bound to the app's engine (\`boundEars\`). The call is pure, so bundles that only use the
// EARS constants above drop it.

import { boundEars, defineEars, type EarsSchema, type ShapeOf, type ShortCode } from '@apackdev/sdk/ears';
import type { SdkEntityShapes } from '@apackdev/sdk';
${ownNodes ? "import type { NodeEntity } from './types.ts';\n" : ''}${shapeImports.join('\n')}

${[...depShapes.imports, ...depNodes.imports].join('\n')}

/** Entity shapes this pack declares */
export type OwnEntityShapes = {
${shapeEntries.join('\n')}
};

/** The step node types of this pack and its dependencies; never when none defines one */
export type PackStepNodes = ${packNodes};

/**
 * Every entity shape this pack can read: the SDK's, its own and its dependencies'. Node is the union of
 * the step node types (NodeBase when no step defines one), not an intersection of each pack's.
 */
export type PackShapes = Omit<SdkEntityShapes & OwnEntityShapes${depShapes.aliases.map((a) => ` & ${a}`).join('')}, 'Node'> & {
  Node: [PackStepNodes] extends [never] ? SdkEntityShapes['Node'] : PackStepNodes;
};

/** An entity type's shape in this pack; undeclared types read as base fields plus \`unknown\` values. */
export type EntityShape<E extends string> = ShapeOf<PackShapes, E>;

/**
 * A numbered entity's short code type, \`ShortCode<prefix>\` from the prefix its manifest entry declares
 * (\`ShortCodeOf<'Thread'>\` is THR-<n>): this pack's, its dependencies' and the SDK's. Never for an entity
 * that isn't numbered, or one declared without a shape.
 */
export type ShortCodeOf<E extends keyof PackShapes> = PackShapes[E] extends { shortCode: infer C } ? C : never;

/**
 * Entity names the helpers below accept as literals: this pack's, its dependencies' and the SDK's. A name
 * known only at runtime (typed \`string\`) is accepted unchecked.
 */
export type EntityName = ${entityNames.join(' | ')};

/** What the helpers below check against: this pack's shapes, entity names, relation kinds (and which are weighted) and roles */
export interface PackSchema extends EarsSchema {
  shapes: PackShapes;
  names: EntityName;
  relKinds: EARS.RelKind;
  weightedKinds: EARS.WeightedKind;
  roles: EARS.RoleKind;
  rankIndexes: EARS.RankIndex;
}

export { afterCommit, savepoint } from '@apackdev/sdk/ears';

export const {
  query, create, upsert, write, transact, newId, now, getAttr,
} = /*#__PURE__*/ defineEars<PackSchema>(boundEars);
`;
}

/**
 * What each of this pack's own entities holds a created row to: the fields the engine refuses a created row without,
 * read off its shape, and the prefix it numbers a short code with, which its manifest entry declares (`shortCode`).
 * The shape declares no `shortCode`: the engine writes it, and `#generated/ears` types it from that same prefix, so
 * the type and the numbering have one source. Its `indexes`, and its text and vector indexes (`search`, `embed`), are
 * its manifest entry's, each over fields its shape declares. An entity with neither a shape, a prefix nor an index is held to nothing, and a dependency's register
 * their own.
 */
export function rowRulesLiteral(context: GenerationContext): string {
  const { manifest, depSnapshots } = context;
  const entities = _packEntities(manifest);
  const prefixes = new Map(entities.flatMap(({ name, shortCode }) => (shortCode ? [[name, shortCode] as const] : [])));
  const indexed = new Map(entities.flatMap(({ name, indexes }) => (indexes ? [[name, indexes] as const] : [])));
  const searched = new Map(entities.flatMap(({ name, search }) => (search ? [[name, search] as const] : [])));
  const embedded = new Map(entities.flatMap(({ name, embed }) => (embed ? [[name, embed] as const] : [])));
  const substringed = new Map(entities.flatMap(({ name, substrings }) => (substrings ? [[name, substrings] as const] : [])));
  const ordered = new Set(entities.flatMap(({ name, changeOrder }) => (changeOrder ? [name] : [])));
  // A prefix numbers one type across the app, so a dependency's are taken as the SDK's are: a collision fails the
  // build here, rather than the install at the host registry. A dependency's snapshot carries its manifest whole
  const taken = new Map<string, string>();
  for (const [depId, snapshot] of depSnapshots) {
    for (const [type, prefix] of Object.entries(_packShortCodes(snapshot.manifest)))
      taken.set(prefix, `${type} of the dependency "${depId}"`);
  }
  for (const [entity, prefix] of prefixes) {
    const owner = taken.get(prefix);
    if (owner) throw new Error(`Entity "${entity}": the short code prefix "${prefix}" numbers ${owner}: choose another`);
  }
  const shaped = new Set<string>();
  const rules: Record<string, RowRules> = {};
  for (const { entity, exportName, source, file } of packShapes(context)) {
    shaped.add(entity);
    const { required, declaresShortCode, fields, types } = shapeTypes(context).rowRulesOf(file, exportName);
    const declared = prefixes.get(entity);
    // The engine writes a short code and #generated/ears types it, from the prefix the entry declares: a shape
    // declaring the field would be a second account of it, which could disagree with the first
    if (declaresShortCode) {
      throw new Error(
        `Entity "${entity}": ${source}#${exportName} declares shortCode, which the engine writes: `
          + (declared === undefined
            ? 'remove it, or number the entity by giving its manifest entry a "shortCode" prefix'
            : `remove it — the manifest entry's "${declared}" types the field, as ShortCodeOf<'${entity}'> from #generated/ears`),
      );
    }
    // The database is told of each required field, and holds a field's name lowerCamelCase
    const unnamed = required.filter((field) => !_FIELD_NAME_PATTERN.test(field));
    if (unnamed.length > 0) {
      throw new Error(
        `Entity "${entity}": ${source}#${exportName} requires ${unnamed.map((field) => `"${field}"`).join(', ')}, `
          + "which the database can't hold as a required field: name it lowerCamelCase, or make it optional",
      );
    }
    const indexes = indexed.get(entity);
    // An index names a field the shape declares: one it doesn't is a typo, or a field that is gone
    const unknown = indexes?.filter((field) => !fields.includes(field) && field !== 'shortCode') ?? [];
    if (unknown.length > 0) {
      throw new Error(
        `Entity "${entity}": its indexes name ${unknown.map((field) => `"${field}"`).join(', ')}, which ${source}#${exportName} doesn't declare`,
      );
    }
    // A text index reads fields the shape declares, as an index does
    const search = searched.get(entity);
    const embed = embedded.get(entity);
    const substrings = substringed.get(entity);
    for (const [index, named] of [
      ['search', Object.keys(search?.fields ?? {})],
      ['embed', embed?.from ?? []],
      ['substrings', substrings ?? []],
    ] as const) {
      const unread = named.filter((field) => !fields.includes(field));
      if (unread.length > 0) {
        throw new Error(
          `Entity "${entity}": its ${index} names ${unread.map((field) => `"${field}"`).join(', ')}, which ${source}#${exportName} doesn't declare`,
        );
      }
    }
    rules[entity] = {
      required,
      ...(declared !== undefined && { shortCode: declared }),
      ...(indexes && { indexes }),
      ...(search && { search }),
      ...(embed && { embed }),
      ...(substrings && { substrings }),
      ...(ordered.has(entity) && { changeOrder: true }),
      ...(Object.keys(types).length > 0 && { fields: types }),
    };
  }
  for (const { name: entity, shortCode, indexes, search, embed, substrings, changeOrder } of entities) {
    if (
      shaped.has(entity)
      || (shortCode === undefined
        && indexes === undefined
        && search === undefined
        && embed === undefined
        && substrings === undefined
        && !changeOrder)
    )
      continue;
    rules[entity] = {
      required: [],
      ...(shortCode !== undefined && { shortCode }),
      ...(indexes && { indexes }),
      ...(search && { search }),
      ...(embed && { embed }),
      ...(substrings && { substrings }),
      ...(changeOrder && { changeOrder: true }),
    };
  }
  return dataLiteral(rules);
}

/** This pack's own shaped entities, each shape checked to be a type its module exports unless `checked` is false */
function packShapes(
  context: GenerationContext,
  checked = true,
): Array<{ entity: string; source: string; exportName: string; file: string }> {
  const { manifest } = context;
  return _packEntities(manifest).flatMap(({ name: entity, shape }) => {
    if (shape === null) return [];
    const { source, exportName, file } = exportTarget(context, `Entity shape "${entity}"`, shape, TYPE_MODULE_EXTENSIONS);
    if (!checked) return [{ entity, source, exportName, file }];
    try {
      if (!moduleReader(context).hasTypeExport(file, exportName)) {
        throw new Error(`${source} doesn't export a type named "${exportName}"`);
      }
    } catch (error) {
      throw new Error(`Entity shape "${entity}": ${error instanceof Error ? error.message : String(error)}`);
    }
    return [{ entity, source, exportName, file }];
  });
}

/** Imports and map entries for this pack's own entity shapes. Dependencies' come from their facade types. */
function entityShapeEntries(context: GenerationContext, checkShapes = true): { imports: string[]; entries: string[] } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const entries: string[] = [];
  const prefixes = new Map(_packEntities(manifest).flatMap(({ name, shortCode }) => (shortCode ? [[name, shortCode] as const] : [])));
  for (const { entity, source, exportName: typeName } of packShapes(context, checkShapes)) {
    if ((SDK_SHAPED_ENTITIES as readonly string[]).includes(entity)) {
      throw new Error(`Entity shape "${entity}": the SDK declares this entity's shape; remove its entity declaration`);
    }
    const alias = `__shape_${entity.replace(/[^A-Za-z0-9_$]/g, '_')}`;
    imports.push(`import type { ${typeName} as ${alias} } from '${toImportPath(root, source)}';`);
    // A numbered entity's row holds the short code the engine writes, typed by its entry's prefix
    const prefix = prefixes.get(entity);
    entries.push(`  '${entity}': ${alias}${prefix ? ` & { shortCode: ShortCode<'${prefix}'> }` : ''};`);
  }
  return { imports, entries };
}

/**
 * The reader of the shapes' field types. A shape names its ids' types through this pack's #generated/ears, which this
 * run writes only after reading the shapes and which a clean checkout doesn't have, so this reader is handed the one
 * this run will write: a field's type reads the same whatever the directory held before
 */
function shapeTypes(context: GenerationContext): ModuleExports {
  const { facadeSources, root } = context;
  if (context.shapeReader) return context.shapeReader;
  const sources = new Map([...facadeSources, [resolve(root, 'src/__generated__/ears.ts'), generateEars(context, false)]]);
  return (context.shapeReader = createModuleExports(
    root,
    [...packShapes(context, false).map(({ file }) => file), ...sources.keys()],
    sources,
  ));
}
