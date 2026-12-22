/**
 * What a manifest's export targets resolve to: the file and export behind each `"path#export"`, and the contracts
 * read from them.
 */
import { findSourceModule, SCRIPT_MODULE_EXTENSIONS, TYPE_MODULE_EXTENSIONS } from '../source-module.ts';
import { _packEntityTypes, _parseModuleReference, type PackEventContracts } from '@apackdev/sdk/framework';
import { createModuleExports, type ModuleExport, type ModuleExports } from '../module-exports.ts';
import { type PackFeature, packFeatures } from '@apackdev/pack-format';
import { SDK_ENTITIES } from '@apackdev/sdk/types';
import { relative, resolve } from 'path';
import { PACK_TYPES_FACADE, _depTypesFile, depAlias } from './output.ts';
import type { GenerationContext } from './context.ts';

/** The pack source file a manifest path names: the file itself, `<path>.ts` or `<path>/index.ts` */
export function sourceFileOf(root: string, manifestPath: string, label = `Module "${manifestPath}"`): string | undefined {
  return findSourceModule(root, manifestPath, SCRIPT_MODULE_EXTENSIONS, label);
}

/** A `"path#exportName"` manifest value: the source path, the export and the file */
export function exportTarget(
  context: GenerationContext,
  label: string,
  target: string,
  extensions: readonly string[] = SCRIPT_MODULE_EXTENSIONS,
): { source: string; exportName: string; file: string } {
  const { root } = context;
  const { source, exportName } = _parseModuleReference(target, label);
  const file = findSourceModule(root, source, extensions, label);
  if (!file) throw new Error(`${label}: no file found at ${source} (.ts or /index.ts)`);
  return { source, exportName, file };
}

/** Every file whose exports codegen reads, so one TypeScript program covers them all */
function exportedFromFiles(context: GenerationContext): string[] {
  const { moduleTargets, root } = context;
  const files = moduleTargets.flatMap(({ source, kind, label }) => {
    if (source.endsWith('.vue')) return [];
    const file = findSourceModule(
      root,
      source,
      kind === 'type' || kind === 'types' ? TYPE_MODULE_EXTENSIONS : SCRIPT_MODULE_EXTENSIONS,
      label,
    );
    return file ? [file] : [];
  });
  return [...new Set(files)];
}

export function moduleReader(context: GenerationContext): ModuleExports {
  const { root, facadeSources } = context;
  return (context.moduleExports ??= createModuleExports(root, [...exportedFromFiles(context), ...facadeSources.keys()], facadeSources));
}

export function exportOf(context: GenerationContext, file: string, name: string): ModuleExport | undefined {
  return moduleReader(context).exportOf(file, name);
}

function outgoingEventTypesOf(context: GenerationContext, file: string, name: string): string[] {
  return moduleReader(context).outgoingEventTypesOf(file, name);
}

function inboxEventTypesOf(context: GenerationContext, file: string, name: string): string[] {
  return moduleReader(context).inboxEventTypesOf(file, name);
}

/** Where a contract lives: the module as the manifest spells it, the resolved file, and the type's name */
type ContractTarget = { source: string; exportName: string; file: string };

/**
 * A feature's contract, as `apack.json` names it at `features[].<kind>.contract` — the module and the type in
 * it. A feature that names none publishes nothing: a system with no surface of its own sends nothing anyone
 * receives, and a surface without one still receives its own system's events.
 *
 * The contract is a *type*, so the check is that the module declares one: a name that is only a value is the
 * mistake worth catching, since reading it would silently yield an empty inbox.
 */
export function contractTarget(context: GenerationContext, feature: PackFeature, kind: 'system' | 'surface'): ContractTarget | undefined {
  const declared = kind === 'system' ? feature.system?.contract : feature.surface?.contract;
  if (!declared) return undefined;
  const label = `Feature "${feature.id}": ${kind}.contract`;
  const target = exportTarget(context, label, declared);
  const info = exportOf(context, target.file, target.exportName);
  if (!info) throw new Error(`${label}: ${target.source} doesn't export "${target.exportName}"`);
  if (!info.type)
    throw new Error(
      `${label}: ${target.source} exports "${target.exportName}" only as a value, not a type. A ${kind}'s contract is a declared type codegen reads without running anything`,
    );
  return target;
}

/** The contract each of `features` declares for `kind`, by feature id; a feature that declares none is absent */
export function contractsOf(context: GenerationContext, features: PackFeature[], kind: 'system' | 'surface'): Map<string, ContractTarget> {
  return new Map(
    features.flatMap((feature) => {
      const target = contractTarget(context, feature, kind);
      return target ? [[feature.id, target] as const] : [];
    }),
  );
}

/** Read contract metadata without execution, attributing failures to its feature. */
function contractTypes(
  context: GenerationContext,
  feature: PackFeature,
  kind: 'system' | 'surface',
  read: (file: string, name: string) => string[],
): string[] {
  const contract = contractTarget(context, feature, kind);
  if (!contract) return [];
  try {
    return read(contract.file, contract.exportName);
  } catch (err) {
    (err as Error).message = `Feature "${feature.id}": ${(err as Error).message}`;
    throw err;
  }
}

/** A feature's system's declared asks, each with the failure kinds its contract gives it */
function askKinds(context: GenerationContext, feature: PackFeature): Record<string, string[]> {
  const contract = contractTarget(context, feature, 'system');
  if (!contract) return {};
  try {
    return moduleReader(context).askKindsOf(contract.file, contract.exportName);
  } catch (err) {
    (err as Error).message = `Feature "${feature.id}": ${(err as Error).message}`;
    throw err;
  }
}

/** The event types a feature's system sends, read from its contract */
export function sentEventTypes(context: GenerationContext, feature: PackFeature): string[] {
  return contractTypes(context, feature, 'system', (file, name) => outgoingEventTypesOf(context, file, name));
}

/** The event types a surface's contract declares that any other surface or system may send it */
function acceptedEventTypes(context: GenerationContext, feature: PackFeature): string[] {
  return contractTypes(context, feature, 'surface', (file, name) => inboxEventTypesOf(context, file, name));
}

/**
 * The event types one of this pack's surfaces receives: what its own feature's system sends it, and every audience
 * of the inbox its contract declares. The bus checks each send against this (`getSurfaceEventValidationMap`).
 *
 * One flat list, deliberately: the audiences are a type-level split, and a passing check here means the event's
 * **shape** was accepted, not that this sender was allowed to send it. `Message.from` is a label the generated
 * sends stamp, not a claim the bus checks — `docs/archive/goals/goal-sender-enforced-audiences.md` says why.
 */
function receivedEventTypes(context: GenerationContext, feature: PackFeature): string[] {
  const own = feature.system ? sentEventTypes(context, feature) : [];
  return [...new Set([...own, ...acceptedEventTypes(context, feature)])].sort();
}

export function eventContracts(context: GenerationContext): PackEventContracts {
  const { manifest } = context;
  return (context.eventContracts ??= Object.fromEntries(
    packFeatures(manifest)
      .filter((feature) => feature.system || feature.surface)
      .map((feature) => [
        feature.id,
        {
          ...(feature.system && {
            system: (() => {
              const asks = askKinds(context, feature);
              return {
                // An ask is an event the system receives, so its name is among what a sender may send it
                incoming: [
                  ...new Set([
                    ...contractTypes(context, feature, 'system', (file, name) => moduleReader(context).incomingEventTypesOf(file, name)),
                    ...(feature.system.events?.incoming ?? []),
                    ...Object.keys(asks),
                  ]),
                ].sort(),
                outgoing: [...new Set(sentEventTypes(context, feature))].sort(),
                ...(Object.keys(asks).length > 0 && { asks }),
              };
            })(),
          }),
          ...(feature.surface && { surface: { receives: receivedEventTypes(context, feature) } }),
        },
      ]),
  ));
}

export function entityDestinations(context: GenerationContext): Record<string, string> {
  const { manifest, depSnapshots } = context;
  const known = new Set([
    ...Object.values(SDK_ENTITIES),
    ...Object.keys(_packEntityTypes(manifest)),
    ...[...depSnapshots.values()].flatMap((snapshot) => Object.keys(snapshot.types.entities)),
  ]);
  const claims = new Map<string, string>();
  for (const feature of packFeatures(manifest)) {
    for (const entity of contractTypes(context, feature, 'surface', (file, name) =>
      moduleReader(context).openedEntityTypesOf(file, name),
    )) {
      if (!known.has(entity)) throw new Error(`Feature "${feature.id}": Contract.opens names unknown entity "${entity}"`);
      const owner = claims.get(entity);
      if (owner !== undefined) throw new Error(`Entity destination "${entity}" claimed by both features "${owner}" and "${feature.id}"`);
      claims.set(entity, feature.id);
    }
  }
  return Object.fromEntries([...claims].sort(([a], [b]) => a.localeCompare(b, 'en')));
}

/** A manifest path naming a component file, taken by its default export */
export function componentFile(context: GenerationContext, label: string, manifestPath: string): string {
  const { root } = context;
  const file = findSourceModule(root, manifestPath, [...SCRIPT_MODULE_EXTENSIONS, '.vue'], label);
  if (!file) throw new Error(`${label}: no file at ${manifestPath}`);
  return relative(root, file).split('\\').join('/');
}

/** A `"path#exportName"` target that must export a runtime value */
export function valueExport(
  context: GenerationContext,
  label: string,
  target: string,
): { source: string; exportName: string; value: NonNullable<ModuleExport['value']> } {
  const { source, exportName, file } = exportTarget(context, label, target);
  const info = exportOf(context, file, exportName);
  if (!info) throw new Error(`${label}: ${source} doesn't export "${exportName}"`);
  if (!info.value) throw new Error(`${label}: ${source} exports "${exportName}" only as a type, not a value`);
  return { source, exportName, value: info.value };
}

/** A service: `"path#exportName"` of the service object (an object literal or a class instance) */
export function serviceExport(context: GenerationContext, key: string, target: string): { source: string; exportName: string } {
  const label = `Service "${key}"`;
  const { source, exportName, value } = valueExport(context, label, target);
  if (value === 'function')
    throw new Error(
      `${label}: "${exportName}" in ${source} is a function; export the service object itself (export const ${exportName} = { … })`,
    );
  if (value === 'class')
    throw new Error(`${label}: "${exportName}" in ${source} is a class; export an instance of it (export const <name> = new …)`);
  return { source, exportName };
}

/** `import type { name as alias }` from each dependency's facade, and the aliases */
export function depTypeImports(
  context: GenerationContext,
  name: string,
  from: readonly string[] = context.depIds,
): { imports: string[]; aliases: string[] } {
  const { root } = context;
  for (const depId of from) {
    const file = resolve(root, _depTypesFile(depId));
    try {
      if (!moduleReader(context).hasTypeExport(file, name)) throw new Error(`does not export required type "${name}"`);
    } catch (error) {
      throw new Error(
        `Dependency "${depId}" has an unusable ${PACK_TYPES_FACADE} facade: ${error instanceof Error ? error.message : String(error)}; rebuild that dependency with "apack pack build"`,
        { cause: error },
      );
    }
  }
  return {
    imports: from.map((depId) => `import type { ${name} as ${depAlias(depId, name)} } from './deps/${depId}.ts';`),
    aliases: from.map((depId) => depAlias(depId, name)),
  };
}

/** Whole-module readers take conventional exports; Vue's component export is compiled by the SFC build. */
export function checkConventionalExports(context: GenerationContext): void {
  const { root, moduleTargets } = context;
  for (const { source, kind, label, conventionalExport } of moduleTargets) {
    if (!conventionalExport || (kind === 'component' && source.endsWith('.vue'))) continue;
    const file = findSourceModule(root, source, SCRIPT_MODULE_EXTENSIONS, label);
    if (!file) throw new Error(`${label}: no module found at ${source}`);
    if (!exportOf(context, file, conventionalExport)?.value) {
      throw new Error(`${label}: ${source} doesn't export "${conventionalExport}" as a value`);
    }
  }
}
