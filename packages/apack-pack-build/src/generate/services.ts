/**
 * `types.ts` and `services.ts`: the type barrel and the typed `services`.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { packFeatures } from '@apackdev/pack-format';
import { resolveTypeModule } from '../type-module.ts';
import { _packServiceDeclarations } from '@apackdev/sdk/framework';
import { propertyKey } from '../code-literals.ts';
import { HEADER, toImportPath } from './output.ts';
import { depTypeImports, serviceExport } from './targets.ts';
import type { GenerationContext } from './context.ts';

/** Step node shapes come only from the explicitly declared type modules. */
export function stepNodeTypes(context: GenerationContext): Array<{ name: string; importPath: string }> {
  const { stepDefinitions, root } = context;
  const sources = [...new Set(stepDefinitions.flatMap((step) => (step.types === undefined ? [] : [step.types])))];
  return sources.flatMap((source) =>
    [...readFileSync(join(root, source), 'utf-8').matchAll(/export\s+interface\s+(\w+)\s+extends\s+NodeBase\b/g)].map((m) => ({
      name: m[1],
      importPath: toImportPath(root, source),
    })),
  );
}

export function generateTypes(context: GenerationContext): string {
  const { manifest, root } = context;
  // Type contributions are independent of systems; only explicitly declared modules enter the barrel.
  const perFeature = packFeatures(manifest)
    .flatMap(({ id, types }) => {
      if (types === undefined) return [];
      const source = resolveTypeModule(root, types, `Feature "${id}": types`);
      return [`export type * from '${toImportPath(root, source)}';`];
    })
    .join('\n\n');

  const nodeTypes = stepNodeTypes(context);
  const nodeEntity = nodeTypes.length
    ? `${nodeTypes.map((n) => `import type { ${n.name} } from '${n.importPath}';`).join('\n')}\n\n`
      + "/** Discriminated union (on `nodeType`) of this pack's step node entities. */\n"
      + `export type NodeEntity = ${nodeTypes.map((n) => n.name).join(' | ')};\n`
    : '';

  // Only this pack's own types: SDK types are imported from the SDK
  return `${HEADER}
${perFeature}
${nodeEntity}`;
}

export function generateServices(context: GenerationContext): string {
  const { manifest, root, selectedServices, depIds } = context;
  const provided = _packServiceDeclarations({ id: manifest.id, features: manifest.features, services: manifest.extensions?.services });
  const imports: string[] = [];
  const entries: string[] = [];

  // Imports are aliased so a service name can't shadow a generated binding (e.g. `services`)
  function addService(key: string, target: string) {
    const { source, exportName } = serviceExport(context, key, target);
    const local = `__service_${key}`;
    imports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
    entries.push(`  ${propertyKey(key, key)}: ${local},`);
  }

  for (const { name, target } of provided) addService(name, target);

  const deps = depTypeImports(context, 'Services');
  const hostKeys = selectedServices
    .filter((entry) => entry.packId === 'host' && !['repository', 'emitter'].includes(entry.name))
    .map((entry) => JSON.stringify(entry.name))
    .join(' | ');
  const selectedDependencies = depIds.flatMap((id, index) => {
    const keys = selectedServices.filter((entry) => entry.packId === id).map((entry) => JSON.stringify(entry.name));
    return keys.length ? [`Pick<${deps.aliases[index]}, ${keys.join(' | ')}>`] : [];
  });

  return `${HEADER}
import type { EARS } from '@apackdev/sdk';
import type { HostServices, PackServiceAccess } from '@apackdev/sdk/services';
import { runtimeServices } from './runtime-services.ts';
import type { TypedSendToSurface, TypedSendToWindow, TypedTell } from '@apackdev/sdk/events';
import type { Repositories } from './repository.ts';
import type { QualifiedSurfaceEvents, QualifiedSystemEvents } from './events.ts';
${imports.join('\n')}
${deps.imports.filter((_, index) => selectedServices.some((entry) => entry.packId === depIds[index])).join('\n')}

export const featureServices = {
${entries.join('\n')}
};

/**
 * \`services.emitter\`, typed with this pack's events. A system and a surface are both named
 * \`<pack>/<feature>\`, this pack's own and the host's too; a system may also be a role.
 *
 * Naming its own pack is the point, not a gap left by the action having no pack scope. An action is content,
 * not source: a row a user can edit in the Actions surface, read in the DB console, export to a content file and
 * copy into another pack. A bare name would rebind on that copy — \`'threads'\` quietly meaning the new pack's
 * feature, or nothing — where a ref that no longer fits is wrong visibly, and is refused at the bus rather
 * than doing something else.
 */
export type PackEmitter = Omit<HostServices['emitter'], 'broadcast' | 'sendToWindow' | 'tell'> & {
  broadcast: TypedSendToSurface<QualifiedSurfaceEvents>;
  sendToWindow: TypedSendToWindow<QualifiedSurfaceEvents>;
  tell: TypedTell<QualifiedSystemEvents>;
};

/**
 * The declared service selection: own services, the SDK baseline and explicitly consumed APIs.
 * The featureServices value itself stays feature-only.
 */
export type Services = typeof featureServices & Pick<HostServices, ${hostKeys}> & { repository: Repositories; emitter: PackEmitter }${selectedDependencies.map((type) => ` & ${type}`).join('')};

/** The host's services proxy, typed with this pack's feature services. */
export let services = runtimeServices.services as unknown as Services;
export let servicesForAction = runtimeServices.servicesForAction as (label: string) => Services;

/** Rebinding publishes a fresh facade; retained roots keep their retired lifetime. */
export function bindServices(source: PackServiceAccess): () => void {
  const dispose = runtimeServices.bindServices(source);
  services = runtimeServices.services as unknown as Services;
  servicesForAction = runtimeServices.servicesForAction as (label: string) => Services;
  return () => {
    try { dispose(); }
    finally {
      services = runtimeServices.services as unknown as Services;
      servicesForAction = runtimeServices.servicesForAction as (label: string) => Services;
    }
  };
}
export type EntityId = EARS.EntityId;
`;
}
