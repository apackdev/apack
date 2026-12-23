/**
 * `repository.ts`, `repositories.ts`, `pack-types.ts` and `references.ts`.
 */
import { type PackFeature, packFeatures, PROVENANCE_KINDS } from '@apackdev/pack-format';
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { _parseModuleReference } from '@apackdev/sdk/framework';
import { findSourceModule } from '../source-module.ts';
import { depTypeImports, exportOf, sourceFileOf, valueExport } from './targets.ts';
import { HEADER, toImportPath } from './output.ts';
import { type GenerationContext, publishesSurfaceState, publishesViews } from './context.ts';

/** [name, source module specifier, export name] of each repository the manifest declares */
export function repositoryEntries(context: GenerationContext): [string, string, string][] {
  const { manifest, root } = context;
  const seen = new Map<string, string>();
  return packFeatures(manifest).flatMap((f) =>
    Object.entries(f.repositories ?? {}).map(([name, target]) => {
      if (seen.has(name)) throw new Error(`Repository "${name}" is declared by features "${seen.get(name)}" and "${f.id}"`);
      seen.set(name, f.id);
      const { source, exportName } = valueExport(context, `Repository "${name}" (feature "${f.id}")`, target);
      return [name, toImportPath(root, source), exportName] as [string, string, string];
    }),
  );
}

export function hasRepositories(context: GenerationContext): boolean {
  const { manifest } = context;
  return packFeatures(manifest).some((f) => Object.keys(f.repositories ?? {}).length > 0);
}

/** `repository`, typed with this pack's repositories and its dependencies'. Type-only imports: no cycles. */
export function generateRepository(context: GenerationContext): string {
  const entries = repositoryEntries(context);
  const deps = depTypeImports(context, 'Repositories');
  return `${HEADER}
import { repository as registeredRepository } from '@apackdev/sdk/services';
${entries.map(([name, path, exportName]) => `import type { ${exportName} as __repo_${name} } from '${path}';`).join('\n')}
${deps.imports.join('\n')}

/** The repositories this pack declares (apack.json features[].repositories) */
export type OwnRepositories = {
${entries.map(([name]) => `  ${propertyKey(name, name)}: typeof __repo_${name};`).join('\n')}
};

/** Every repository this pack can use: its own and its dependencies' */
export type Repositories = OwnRepositories${deps.aliases.map((a) => ` & ${a}`).join('')};

export const repository = registeredRepository as unknown as Repositories;
`;
}

/** This pack's repositories by name, which its registration carries (the app holds them with its other contributions) */
export function generateRepositories(context: GenerationContext): string {
  const entries = repositoryEntries(context);
  if (entries.length === 0) return '';
  return `${HEADER}
${entries.map(([name, path, exportName]) => `import { ${exportName} as __repo_${name} } from '${path}';`).join('\n')}

export const repositories: Record<string, unknown> = {
${entries.map(([name]) => `  ${propertyKey(name, name)}: __repo_${name},`).join('\n')}
};
`;
}

/** The facade types dependents import, bundled into dist/types/pack-types.d.ts by \`apack pack build\` */
export function generatePackTypes(context: GenerationContext): string {
  const { manifest } = context;
  // `fe.ts` is generated only for a pack with surfaces, and `PackSurfaceState` lives there; `PackViews` lives in
  // `state.ts` only for a pack with views. Naming either unconditionally leaves the facade bundle unable to resolve it.
  const hasSurfaces = publishesSurfaceState(manifest, manifest.id);
  const hasViews = publishesViews(manifest);
  return `${HEADER}
export type { PackShapes as PackEntityShapes, PackStepNodes } from './ears.ts';
export type { PackSurfaceEvents, PackSystemAsks, PackSystemEvents } from './events.ts';
${hasSurfaces ? "export type { PackSurfaceState } from './fe.ts';\n" : ''}${hasViews ? "export type { PackViews } from './state.ts';\n" : ''}export type { Services } from './services.ts';
export type { Repositories } from './repository.ts';
export type { PackFeatureSettings, PackGroupSettings } from './settings.ts';
`;
}

export function generateReferences(context: GenerationContext): string {
  const { depSnapshots, manifest, root } = context;
  const claims = { referenceTypes: new Map<string, string>(), referenceCategories: new Map<string, string>() };
  for (const kind of Object.keys(claims) as (keyof typeof claims)[]) {
    const claim = (name: string, owner: string) => {
      const previous = claims[kind].get(name);
      if (previous !== undefined && previous !== owner)
        throw new Error(`${kind} "${name}" declared by both packs "${previous}" and "${owner}"`);
      claims[kind].set(name, owner);
    };
    for (const [depId, snapshot] of depSnapshots) {
      for (const [name, owner] of Object.entries(snapshot.provenance?.[kind] ?? {})) claim(name, owner);
      for (const name of PROVENANCE_KINDS[kind](snapshot.manifest)) claim(name, depId);
    }
    for (const name of PROVENANCE_KINDS[kind](manifest)) claim(name, manifest.id);
  }
  for (const feature of packFeatures(manifest)) {
    for (const [name, type] of Object.entries(feature.references?.types ?? {})) {
      if (!claims.referenceCategories.has(type.category))
        throw new Error(`features.${feature.id}.references.types.${name}: undeclared category "${type.category}"`);
    }
  }
  const imports: string[] = [];
  const featureBindings: string[] = [];
  let lazyComponents = false;
  let nextBinding = 0;
  const bind = (label: string, reference: string, callable: boolean, lazy = false): string => {
    const { source, exportName: exported } = _parseModuleReference(reference, label, 'default');
    if (source!.endsWith('.vue')) {
      if (callable || exported !== 'default') throw new Error(`${label}: expected a function export, or a default component export`);
      if (!findSourceModule(root, source, ['.vue'], label)) throw new Error(`${label}: no component found at ${source}`);
    } else {
      const file = sourceFileOf(root, source, label);
      if (!file) throw new Error(`${label}: no module found at ${source}`);
      const value = exportOf(context, file, exported)?.value;
      if (!value || (callable && value !== 'function'))
        throw new Error(`${label}: ${source} must export ${exported} as ${callable ? 'a function' : 'a value'}`);
    }
    if (lazy) {
      lazyComponents = true;
      return `defineAsyncComponent(() => import(${dataLiteral(toImportPath(root, source!))}).then(module => module.${exported}))`;
    }
    const binding = `__reference_${nextBinding++}`;
    const from = dataLiteral(toImportPath(root, source!));
    imports.push(exported === 'default' ? `import ${binding} from ${from};` : `import { ${exported} as ${binding} } from ${from};`);
    return binding;
  };
  const icon = (label: string, declaration: NonNullable<PackFeature['references']>['types'][string]['icon']): string => {
    if (typeof declaration === 'string') {
      const binding = `__reference_${nextBinding++}`;
      imports.push(`import { ${declaration} as ${binding} } from 'lucide-vue-next';`);
      return binding;
    }
    return bind(label, declaration.entry, false, declaration.load === 'lazy');
  };
  for (const feature of packFeatures(manifest)) {
    const references = feature.references;
    if (!references) continue;
    const types: string[] = [];
    const categories: string[] = [];
    for (const [name, type] of Object.entries(references.types)) {
      const label = `features.${feature.id}.references.types.${name}`;
      const { icon: declaredIcon, ...data } = type;
      types.push(`  ${propertyKey(name)}: { ...${dataLiteral(data)}, icon: ${icon(`${label}.icon`, declaredIcon)} },`);
    }
    for (const [name, category] of Object.entries(references.categories)) {
      const label = `features.${feature.id}.references.categories.${name}`;
      categories.push(
        `  ${propertyKey(name)}: { label: ${dataLiteral(category.label)}, icon: ${icon(`${label}.icon`, category.icon)}, useItems: ${bind(`${label}.useItems`, category.useItems, true)} },`,
      );
    }
    featureBindings.push(
      `  ${propertyKey(feature.id)}: { types: {\n${types.join('\n')}\n  }, categories: {\n${categories.join('\n')}\n  } },`,
    );
  }
  if (lazyComponents) imports.push("import { defineAsyncComponent } from 'vue';");
  return `${HEADER}
import type { ReferenceBindings } from '@apackdev/sdk/fe/references';
${imports.join('\n')}
export const FEATURE_REFERENCES: Record<string, ReferenceBindings> = {
${featureBindings.join('\n')}
};

`;
}
