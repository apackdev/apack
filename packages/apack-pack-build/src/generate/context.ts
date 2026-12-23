/**
 * What one generation reads: the pack's manifest, its dependencies, and what is worked out from them once. Every
 * emitter takes it, and makes one generated module of it.
 */
import { resolve, relative } from 'path';
import {
  PROVENANCE_KINDS,
  StepEntrySchema,
  _packServiceSelection,
  packFeatures,
  type PackDependencySnapshot,
  type PackManifest,
  type PackTypeManifest,
  type StepEntry,
} from '@apackdev/pack-format';
import { _packServiceDeclarations, type PackEventContracts } from '@apackdev/sdk/framework';
import { _moduleTargetSource, _packModuleTargets } from '../module-targets.ts';
import type { ModuleExports } from '../module-exports.ts';
import { resolveTypeModule } from '../type-module.ts';
import { PACK_TYPES_FACADE, _depTypesFile } from './output.ts';
import { sourceFileOf } from './targets.ts';

/** One step as codegen reads it: its manifest entry, its type (the map's key) and the directory its modules sit in */
export interface StepDeclaration {
  type: string;
  kind?: 'step' | 'trigger';
  dsl?: StepEntry['dsl'];
  entry: StepEntry;
  types?: string;
  helpers?: string;
}

export interface GenerateEntriesOptions {
  packRoot: string;
  depTypes?: Map<string, PackTypeManifest>;
  depSnapshots?: Map<string, PackDependencySnapshot>;
  validateSettings?: (definition: import('@apackdev/sdk/framework').SettingsDefinition) => void;
}

/**
 * Whether a pack publishes `PackSurfaceState` — it has at least one feature with a surface. Three outputs turn on
 * this one fact and must agree: whether `fe.ts` is emitted, whether `pack-types.ts` re-exports the type, and
 * whether a dependent imports it. Where they disagree, a dependent of a surface-less pack imports a type nothing
 * exports.
 */
export const publishesSurfaceState = (forManifest: PackManifest, packId: string) =>
  PROVENANCE_KINDS.surfaces(forManifest, packId).length > 0;

/**
 * Whether a pack publishes `PackViews` — it has at least one feature declaring `views`. Three outputs turn on this
 * one fact and must agree: whether `state.ts` emits `PackViews`, whether `pack-types.ts` re-exports it, and whether
 * a dependent imports it.
 */
export const publishesViews = (forManifest: PackManifest) => packFeatures(forManifest).some((f) => Boolean(f.views));

/**
 * The repository names the pack's direct dependencies declare, with the pack declaring each. A name
 * this pack declares too fails the build: the app's registry refuses a pack whose repository name
 * another registered pack holds, so the pack would build and then break the app at registration.
 */
function checkRepositoryNames(manifest: PackManifest, depSnapshots: ReadonlyMap<string, PackDependencySnapshot>): void {
  const taken = new Map<string, string>();
  for (const [depId, snap] of depSnapshots) {
    for (const feature of packFeatures(snap.manifest)) {
      for (const name of Object.keys(feature.repositories ?? {})) taken.set(name, depId);
    }
  }
  for (const feature of packFeatures(manifest)) {
    for (const name of Object.keys(feature.repositories ?? {})) {
      const owner = taken.get(name);
      if (owner) {
        throw new Error(
          `Repository "${name}" (feature "${feature.id}") is declared by "${owner}", which this pack depends on: the app refuses a pack whose repository name another pack registered, so rename it in apack.json \`repositories\``,
        );
      }
    }
  }
}

/**
 * Providers share the host's flat service namespace even when consumers select qualified refs.
 * Report collisions here rather than waiting for runtime registration; filtering is not ownership.
 */
function checkServiceNames(manifest: PackManifest, depSnapshots: ReadonlyMap<string, PackDependencySnapshot>): void {
  const serviceNames = (m: PackManifest): string[] =>
    _packServiceDeclarations({
      id: m.id,
      features: m.features,
      services: m.extensions?.services,
    }).map((entry) => entry.name);
  const taken = new Map<string, string>();
  for (const [depId, snap] of depSnapshots) {
    for (const name of serviceNames(snap.manifest)) {
      const owner = taken.get(name);
      if (owner && owner !== depId) {
        throw new Error(
          `Service "${name}" is declared by both "${owner}" and "${depId}", which this pack depends on: their services are intersected into one \`services\`, so the two would silently merge. Only one of them can provide it.`,
        );
      }
      taken.set(name, depId);
    }
  }
  for (const name of serviceNames(manifest)) {
    const owner = taken.get(name);
    if (owner) {
      throw new Error(
        `Service "${name}" is declared by "${owner}", which this pack depends on: the app refuses a pack whose service name another pack registered, so rename it in apack.json \`services\``,
      );
    }
  }
}

export interface GenerationContext extends Pick<GenerateEntriesOptions, 'depTypes' | 'validateSettings'> {
  readonly manifest: PackManifest;
  /** The pack's directory */
  readonly root: string;
  readonly depSnapshots: Map<string, PackDependencySnapshot>;
  readonly depIds: readonly string[];
  /** Each dependency's facade types, and the same by the file this pack reads them from */
  readonly depFacades: ReadonlyMap<string, string>;
  readonly facadeSources: ReadonlyMap<string, string>;
  /** The dependencies whose facade publishes `PackSurfaceState`, and those whose facade publishes `PackViews` */
  readonly depsWithSurfaces: readonly string[];
  readonly depsWithViews: readonly string[];
  readonly selectedServices: ReturnType<typeof _packServiceSelection>;
  readonly moduleTargets: ReadonlyArray<ReturnType<typeof _packModuleTargets>[number] & { source: string }>;
  readonly stepDefinitions: readonly StepDeclaration[];
  /**
   * Read on first use and kept: each is a TypeScript program or is read from one, and a pack without contracts, shapes
   * or export targets needs none (`moduleReader`, `shapeTypes`, `eventContracts`)
   */
  moduleExports?: ModuleExports;
  shapeReader?: ModuleExports;
  eventContracts?: PackEventContracts;
}

/** Step type and helper modules are explicit declarations, independent of executable facet locations. */
function stepDeclarations(manifest: PackManifest, root: string): StepDeclaration[] {
  return Object.entries(manifest.extensions?.steps ?? {}).map(([type, entry]) => {
    const types = entry.types === undefined ? undefined : resolveTypeModule(root, entry.types, `Step "${type}": types`);
    let helpers: string | undefined;
    if (entry.dsl?.helpers !== undefined) {
      const file = sourceFileOf(root, entry.dsl.helpers, `Step "${type}": dsl.helpers`);
      if (!file) throw new Error(`Step "${type}": no helpers module found at ${entry.dsl.helpers}`);
      helpers = relative(root, file).split('\\').join('/');
    }
    return { type, kind: entry.kind, dsl: entry.dsl, entry, types, helpers };
  });
}

export function createGenerationContext(manifest: PackManifest, opts: GenerateEntriesOptions): GenerationContext {
  const root = opts.packRoot;
  for (const entry of Object.values(manifest.extensions?.steps ?? {})) StepEntrySchema.parse(entry);
  const depSnapshots = opts.depSnapshots ?? new Map<string, PackDependencySnapshot>();
  const depIds = [...depSnapshots.keys()];
  const depFacades = new Map(
    [...depSnapshots].map(([depId, snapshot]) => {
      const facade = snapshot.facades[PACK_TYPES_FACADE];
      if (typeof facade !== 'string' || !facade.trim()) {
        throw new Error(
          `Dependency "${depId}" is missing its ${PACK_TYPES_FACADE} facade; rebuild that dependency with "apack pack build" before generating entries`,
        );
      }
      return [depId, facade] as const;
    }),
  );
  const moduleTargets = _packModuleTargets(manifest).map((entry) => ({ ...entry, source: _moduleTargetSource(entry) }));
  checkRepositoryNames(manifest, depSnapshots);
  checkServiceNames(manifest, depSnapshots);
  return {
    manifest,
    root,
    depSnapshots,
    depIds,
    depFacades,
    moduleTargets,
    depTypes: opts.depTypes,
    validateSettings: opts.validateSettings,
    facadeSources: new Map([...depFacades].map(([id, content]) => [resolve(root, _depTypesFile(id)), content])),
    depsWithSurfaces: depIds.filter((depId) => publishesSurfaceState(depSnapshots.get(depId)!.manifest, depId)),
    depsWithViews: depIds.filter((depId) => publishesViews(depSnapshots.get(depId)!.manifest)),
    selectedServices: _packServiceSelection({ ...manifest, services: manifest.extensions?.services }, (id) => {
      const dependency = depSnapshots.get(id)?.manifest;
      return dependency && { ...dependency, services: dependency.extensions?.services };
    }),
    stepDefinitions: stepDeclarations(manifest, root),
  };
}
