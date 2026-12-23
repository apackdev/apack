/**
 * The names a pack's data declarations and its dependencies' add up to, and the `EARS` namespace written from them.
 */
import type { PackManifest, PackProvenance, PackTypeManifest, ProvenanceKind } from '@apackdev/pack-format';
import { _reservedEntries, SDK_ENTITIES, SDK_REL_KINDS, SDK_ROLES } from '@apackdev/sdk/types';
import { hasOwn } from '@apackdev/sdk/utils/pure';
import {
  _packEntities,
  _packEntityTypes,
  _packRanks,
  _packRelationTypes,
  _packRoles,
  _packWeightedKinds,
  type PackDataDeclarations,
} from '@apackdev/sdk/framework';
import { dataLiteral } from '../code-literals.ts';

interface RegistryEntry {
  value: string;
  source: string;
}

/** The registry source of the entities the SDK owns */
const SDK_SOURCE = '@apackdev/sdk';

export function mergeRegistries(
  ownId: string,
  manifest: PackManifest,
  depManifests: Map<string, PackTypeManifest>,
  /**
   * Per dependency, which pack declares each name it surfaces — its snapshot's `provenance`.
   *
   * Per dependency, not merged across them: that distinction is the whole check. Two dependencies
   * naming the same ancestor for a name is a diamond and fine; two naming different packs is a real
   * collision. A single merged record answers "who declares this" and cannot tell those apart.
   */
  depProvenance: Map<string, PackProvenance> = new Map(),
) {
  /** What each kind of declared name reads from: the SDK's own, a dependency's snapshot field and its provenance */
  const KINDS = {
    entity: { sdkOwned: SDK_ENTITIES, fromDep: (dep: PackTypeManifest) => dep.entities, provenance: 'entities' },
    relKind: { sdkOwned: SDK_REL_KINDS, fromDep: (dep: PackTypeManifest) => dep.relKinds, provenance: 'relKinds' },
    role: { sdkOwned: SDK_ROLES, fromDep: (dep: PackTypeManifest) => dep.roles, provenance: 'roles' },
  } as const satisfies Record<
    string,
    { sdkOwned: Record<string, string>; fromDep: (dep: PackTypeManifest) => Record<string, string>; provenance: ProvenanceKind }
  >;

  function merge(own: Record<string, string> = {}, kind: keyof typeof KINDS) {
    // The SDK's own entities, relation kinds and roles are in every pack, and no pack declares them
    const { sdkOwned, fromDep, provenance: provenanceKind } = KINDS[kind];
    const errors = _reservedEntries(own, sdkOwned).map((entry) => `${kind} ${entry} is defined by the SDK; remove it from apack.json`);
    for (const [depId, dep] of depManifests) {
      const depEntries = fromDep(dep);
      for (const entry of _reservedEntries(depEntries, sdkOwned)) {
        errors.push(`${kind} ${entry} from "${depId}" is defined by the SDK: rebuild "${depId}" with the current apack CLI`);
      }
    }
    if (errors.length > 0) throw new Error(`Type conflicts:\n  ${errors.join('\n  ')}`);

    const map = new Map<string, RegistryEntry>();
    // Each name and each value has one source
    const valueSources = new Map<string, string>();
    const sources: Array<[string, Record<string, string>]> = [[ownId, own]];
    for (const [depId, dep] of depManifests) sources.push([depId, fromDep(dep)]);
    /**
     * Who declares a name, rather than which dependency handed it over. A dependency surfaces its own
     * dependencies' names too, so the same ancestor name arrives through every path that reaches it;
     * attributing it to the dependency it came through makes a diamond look like a collision.
     */
    /**
     * `hasOwnProperty` rather than indexing, because these records come off a snapshot read from disk
     * and are indexed by names a manifest chose. `entities`/`relKinds` are unrestricted strings, so a
     * name like `constructor` is legal — and indexing an ordinary object for it finds `Object`'s
     * constructor and returns that function as the declaring pack, instead of falling back to the
     * dependency the name arrived through. (`Object.hasOwn` is newer than the shared lib floor.)
     */
    const declaringPack = (via: string, key: string): string => {
      if (via === ownId) return ownId;
      const declared = depProvenance.get(via)?.[provenanceKind];
      return declared && hasOwn(declared, key) ? declared[key] : via;
    };
    for (const [via, entries] of sources) {
      for (const [key, value] of Object.entries(entries)) {
        const source = declaringPack(via, key);
        const existing = map.get(key)?.source ?? valueSources.get(value);
        if (existing !== undefined && existing !== source) {
          errors.push(`${kind} "${key}" declared by both "${existing}" and "${source}"`);
          continue;
        }
        map.set(key, { value, source });
        valueSources.set(value, source);
      }
    }
    if (errors.length > 0) throw new Error(`Type conflicts:\n  ${errors.join('\n  ')}`);

    for (const [key, value] of Object.entries(sdkOwned)) map.set(key, { value, source: SDK_SOURCE });
    return map;
  }

  // In declaration order, entities first, so the first conflict a pack hears of is its entities'
  const entities = merge(_packEntityTypes(manifest), 'entity');
  const relKinds = merge(_packRelationTypes(manifest), 'relKind');
  // The kinds declared weighted: the pack's own, and those its dependencies' trees declare, which each snapshot's
  // provenance names; a weighted kind is always one of the relation kinds, the SDK declaring none
  const weightedKinds = new Set(
    [
      ...Object.keys(_packWeightedKinds(manifest)),
      ...[...depProvenance.values()].flatMap((provenance) => Object.keys(provenance.weightedKinds ?? {})),
    ].filter((kind) => relKinds.has(kind)),
  );
  // A rank index names what a pack and its dependencies declare, and the SDK: opening the app's database refuses anything
  // else, so a build hears of it first
  const ownRanks = _packRanks(manifest);
  const entityWires = new Set([...entities.values()].map(({ value }) => value));
  const kindWires = new Set([...relKinds.values()].map(({ value }) => value));
  for (const [name, { types, relations }] of Object.entries(ownRanks)) {
    const unknown = [...types.filter((type) => !entityWires.has(type)), ...relations.filter((kind) => !kindWires.has(kind))];
    if (unknown.length)
      throw new Error(`data.ranks.${name} names ${unknown.join(', ')}, which neither this pack, its dependencies nor the SDK declares`);
  }
  const rankIndexes = new Map<string, string>(Object.keys(ownRanks).map((name) => [name, manifest.id]));
  for (const provenance of depProvenance.values()) {
    for (const [name, declaredBy] of Object.entries(provenance.rankIndexes ?? {})) {
      const held = rankIndexes.get(name);
      if (held !== undefined && held !== declaredBy)
        throw new Error(`Type conflicts:\n  rank index "${name}" declared by both "${held}" and "${declaredBy}"`);
      rankIndexes.set(name, declaredBy);
    }
  }
  return {
    entities,
    relKinds,
    weightedKinds,
    rankIndexes: new Set(rankIndexes.keys()),
    roles: merge(_packRoles(manifest), 'role'),
  };
}

function emitNamespaceMembers(ownId: string, registry: Map<string, RegistryEntry>): string[] {
  const lines: string[] = [];
  const groups = new Map<string, string[]>();
  for (const [key, { source }] of registry) {
    const g = groups.get(source) ?? [];
    g.push(key);
    groups.set(source, g);
  }

  const ownKeys = groups.get(ownId);
  if (ownKeys) {
    for (const key of ownKeys) {
      lines.push(
        key === '__proto__'
          ? `    export declare const __proto__: ${dataLiteral(registry.get(key)!.value)};`
          : `    export const ${key} = '${registry.get(key)!.value}';`,
      );
      lines.push(`    export type ${key} = typeof ${key};`);
    }
    groups.delete(ownId);
  }

  for (const [depId, keys] of groups) {
    lines.push(`    // ${depId}`);
    for (const key of keys) {
      lines.push(
        key === '__proto__'
          ? `    export declare const __proto__: ${dataLiteral(registry.get(key)!.value)};`
          : `    export const ${key} = '${registry.get(key)!.value}';`,
      );
      lines.push(`    export type ${key} = typeof ${key};`);
    }
  }

  return lines;
}

// TypeScript emits namespace values as assignments; __proto__ needs an own data property.
function prototypeExport(namespace: string, registry: Map<string, RegistryEntry>): string {
  const entry = registry.get('__proto__');
  return entry
    ? `\n  Object.defineProperty(${namespace}, "__proto__", { value: ${dataLiteral(entry.value)}, enumerable: true, writable: true, configurable: true });`
    : '';
}

export function emitEARS(ownId: string, registry: ReturnType<typeof mergeRegistries>): string {
  const entityMembers = emitNamespaceMembers(ownId, registry.entities);
  const relKindMembers = emitNamespaceMembers(ownId, registry.relKinds);
  const roleMembers = emitNamespaceMembers(ownId, registry.roles);

  // A pack with no entities of its own or its dependencies' keeps an open Entity type; the SDK's
  // Relation alone doesn't close it
  const declaresEntities = [...registry.entities.values()].some(({ source }) => source !== SDK_SOURCE);
  const entityUnion = declaresEntities ? [...registry.entities.keys()].map((k) => `Entity.${k}`).join(' | ') : 'string';
  // Closed: the SDK's kinds and roles are in every pack, so neither list is ever empty
  const relKindList = [...registry.relKinds.keys()].map((k) => `RelKind.${k}`).join(', ');
  const weightedKindList = [...registry.weightedKinds].map((k) => `RelKind.${k}`).join(', ');
  const rankIndexList = [...registry.rankIndexes].map((name) => JSON.stringify(name)).join(', ');
  const roleList = [...registry.roles.keys()].map((k) => `RoleKind.${k}`).join(', ');

  // A namespace without members has no runtime value, and EARS.Entity is read at runtime
  const entityValue =
    entityMembers.length > 0 ? `  export namespace Entity {\n${entityMembers.join('\n')}\n  }` : '  export const Entity = {};';

  return `// Auto-generated by \`apack pack generate-entries\` — do not edit.

export namespace EARS {
${entityValue}${prototypeExport('Entity', registry.entities)}
  export type Entity = ${entityUnion};

  export type EntityId<E extends string = string> = import('@apackdev/sdk').EARS.EntityId<E>;
  export type RelationId = import('@apackdev/sdk').EARS.RelationId;

  export namespace RelKind {
${relKindMembers.join('\n')}
  }
  /** Every relation kind this pack may link with: its own, its dependencies' and the SDK's */
  export const RELATION_KINDS = [${relKindList}] as const;
  export type RelKind = (typeof RELATION_KINDS)[number];
  /** The relation kinds declared \`weighted\`, whose links take a weight: its own and its dependencies' */
  export const WEIGHTED_KINDS = [${weightedKindList}] as const;
  export type WeightedKind = (typeof WEIGHTED_KINDS)[number];
  /** The rank indexes \`ranked\` reads: its own and its dependencies' */
  export const RANK_INDEXES = [${rankIndexList}] as const;
  export type RankIndex = (typeof RANK_INDEXES)[number];
  /** Whether a kind that arrived as data (an event's field, a stored row) is one of them */
  export const isRelKind = (value: unknown): value is RelKind => (RELATION_KINDS as readonly unknown[]).includes(value);

  export namespace RoleKind {
${roleMembers.join('\n')}
  }
  /** Every role this pack may grant: its own, its dependencies' and the SDK's */
  export const ROLES = [${roleList}] as const;
  export type RoleKind = (typeof ROLES)[number];
  /** Whether a role that arrived as data is one of them */
  export const isRole = (value: unknown): value is RoleKind => (ROLES as readonly unknown[]).includes(value);

  export const AttrKindValues = { Role: 'role' } as const;
  export namespace AttrKind {
    export const Role = 'role';
    export type Role = typeof Role;
    export const Custom = <T extends string>(k: T) => k as T & AttrKind;
  }
  export type AttrKind = import('@apackdev/sdk').EARS.AttrKind;

  export type AttributePayloads = import('@apackdev/sdk').EARS.AttributePayloads;
  export type AttributeValue<K extends AttrKind = AttrKind> = import('@apackdev/sdk').EARS.AttributeValue<K>;
  export type AttributeTypeMap = import('@apackdev/sdk').EARS.AttributeTypeMap;
  export type AttributeStore = import('@apackdev/sdk').EARS.AttributeStore;
}

export type BaseEntity = import('@apackdev/sdk/ears').BaseEntity;

export const AllEntities = EARS.Entity;
export type AllEntities = EARS.Entity;
`;
}

/** This pack's explicitly untyped entities, whose fields read as unknown values. */
export function entitiesWithoutShapes(manifest: PackDataDeclarations): string[] {
  return _packEntities(manifest)
    .filter(({ shape }) => shape === null)
    .map(({ name }) => name);
}
