/**
 * What the two pack entries register besides features: blocks, artifacts, migrations, views and projections.
 */
import { _parseModuleReference, type ComponentTarget, MIGRATION_LINES, type SurfaceDeclaration } from '@apackdev/sdk/framework';
import { dataLiteral } from '../code-literals.ts';
import { findSourceModule } from '../source-module.ts';
import { packFeatures } from '@apackdev/pack-format';
import { compareVersions } from '@apackdev/sdk/utils/pure';
import { componentFile, exportOf, sourceFileOf, valueExport } from './targets.ts';
import { toImportPath } from './output.ts';
import type { GenerationContext } from './context.ts';

export function blockDefinitions(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const items = Object.entries(manifest.extensions?.blocks ?? {}).map(([type, entry], index) => {
    const parts = [`type: '${type}'`];
    if (entry.kind) parts.push(`kind: '${entry.kind}'`);
    if (entry.be) {
      const { source, exportName } = valueExport(context, `Block "${type}": be`, entry.be);
      const local = `__blockBE_${index}`;
      imports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
      parts.push(`be: ${local}`);
    }
    return `    { ${parts.join(', ')} },`;
  });
  return { imports, literal: items.length ? `[\n${items.join('\n')}\n  ]` : '' };
}

/**
 * The same blocks for the frontend registration, carrying the component each declares instead of the
 * backend facet. A component is taken by its default export, as a surface's entry is, so the manifest
 * names a file rather than a `"path#export"` target.
 */
export function blockDefinitionsFE(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const items = Object.entries(manifest.extensions?.blocks ?? {}).map(([type, entry], index) => {
    const parts = [`type: '${type}'`];
    if (entry.kind) parts.push(`kind: '${entry.kind}'`);
    if (entry.fe) {
      const local = `__blockFE_${index}`;
      imports.push(`import ${local} from '${toImportPath(root, componentFile(context, `Block "${type}": fe`, entry.fe))}';`);
      parts.push(`fe: { component: ${local} }`);
    }
    return `    { ${parts.join(', ')} },`;
  });
  return { imports, literal: items.length ? `[\n${items.join('\n')}\n  ]` : '' };
}

/** Shared component binding grammar for feature surfaces. */
export function frontendBindings(context: GenerationContext, prefix: string, owner: string) {
  const { root } = context;
  const imports: string[] = [];
  let nextBinding = 0;
  function reference(target: string, label = owner) {
    const parsed = _parseModuleReference(target, label, 'default');
    if (parsed.source.endsWith('.vue')) {
      if (parsed.exportName !== 'default') throw new Error(`${label}: Vue components use their default export`);
      if (!findSourceModule(root, parsed.source, ['.vue'], label)) throw new Error(`${label}: no component found at ${parsed.source}`);
    } else {
      const file = sourceFileOf(root, parsed.source, label);
      if (!file) throw new Error(`${label}: no module found at ${parsed.source}`);
      if (!exportOf(context, file, parsed.exportName)?.value)
        throw new Error(`${label}: ${parsed.source} doesn't export ${parsed.exportName} as a value`);
    }
    return parsed;
  }
  function target(value: string, field?: string): string {
    const { source, exportName } = reference(value, field ? `${owner}.${field}` : owner);
    const binding = `${prefix}_${nextBinding++}`;
    const from = dataLiteral(toImportPath(root, source));
    imports.push(exportName === 'default' ? `import ${binding} from ${from};` : `import { ${exportName} as ${binding} } from ${from};`);
    return binding;
  }
  function component(value: ComponentTarget): string {
    if (typeof value === 'string' || value.load !== 'lazy') return target(typeof value === 'string' ? value : value.entry);
    const { source, exportName } = reference(value.entry);
    imports.push("import { defineAsyncComponent } from 'vue';");
    return `defineAsyncComponent(() => import(${dataLiteral(toImportPath(root, source))}).then(module => module.${exportName}))`;
  }
  function icon(value: NonNullable<SurfaceDeclaration['icon']>): string {
    if (typeof value !== 'string') return component(value);
    const binding = `${prefix}_icon`;
    imports.push(`import { ${value} as ${binding} } from 'lucide-vue-next';`);
    return binding;
  }
  function callable(value: string): string {
    const { value: kind } = valueExport(context, owner, value);
    if (kind !== 'function') throw new Error(`${owner}: expected an exported function`);
    return target(value);
  }
  return { imports, target, component, icon, callable };
}

/** Metadata comes from declarations; exported functions supply only behavior. */
export function migrationEntries(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const imports: string[] = [];
  const lines = MIGRATION_LINES.flatMap((line) => {
    const entries = Object.entries(manifest.migrations?.[line] ?? {}).sort(([a], [b]) => compareVersions(a, b));
    if (entries.length === 0) return [];
    const items = entries.map(([version, target]) => {
      const label = `Migration "${line}/${version}"`;
      const local = `__migration_${line}_${version.replace(/[^A-Za-z0-9]/g, '_')}`;
      const { source, exportName, value } = valueExport(context, label, target.up);
      if (value !== 'function') throw new Error(`${label}: "${exportName}" in ${source} must export an up function`);
      imports.push(`import { ${exportName} as ${local} } from '${toImportPath(root, source)}';`);
      return `      { target: '${version}', description: ${dataLiteral(target.description)}, up: ${local} },`;
    });
    return [`    ${line}: [\n${items.join('\n')}\n    ],`];
  });
  if (lines.length === 0) return { imports: [], literal: '' };
  return { imports, literal: `{\n${lines.join('\n')}\n  }` };
}

/**
 * The artifact types a manifest declares, for the backend registration: the type alone, since both facets
 * an artifact has are frontend ones. This is what keeps `lucide-vue-next` out of the pack's backend
 * bundle, where a barrel of `fe: { icon }` literals put the whole icon set.
 */
export function artifactDefinitions(context: GenerationContext): string {
  const { manifest } = context;
  const items = Object.keys(manifest.extensions?.artifacts ?? {}).map((type) => `    { type: '${type}' },`);
  return items.length ? `[\n${items.join('\n')}\n  ]` : '';
}

/**
 * The same artifacts for the frontend registration, each with the icon it names and the viewer it
 * declares. The icons are imported by name, so the pack's bundle holds those of `lucide-vue-next` it uses.
 */
export function artifactDefinitionsFE(context: GenerationContext): { imports: string[]; literal: string } {
  const { manifest, root } = context;
  const entries = Object.entries(manifest.extensions?.artifacts ?? {});
  if (entries.length === 0) return { imports: [], literal: '' };
  const icons = [...new Set(entries.map(([, entry]) => entry.icon))].sort();
  const imports = [`import { ${icons.join(', ')} } from 'lucide-vue-next';`];
  const items = entries.map(([type, entry], index) => {
    const facet = [`icon: ${entry.icon}`];
    if (entry.fe) {
      const local = `__artifactFE_${index}`;
      imports.push(`import ${local} from '${toImportPath(root, componentFile(context, `Artifact "${type}": fe`, entry.fe))}';`);
      facet.push(`component: ${local}`);
    }
    return `    { type: '${type}', fe: { ${facet.join(', ')} } },`;
  });
  return { imports, literal: `[\n${items.join('\n')}\n  ]` };
}

/** A feature's object of its own by the export the manifest names: its views, its commands, its projections */
interface FeatureObject {
  featureId: string;
  source: string;
  exportName: string;
}

const featureObjects =
  (field: 'views' | 'commands' | 'projections', made: string) =>
  (context: GenerationContext): FeatureObject[] =>
    packFeatures(context.manifest).flatMap((feature) => {
      const target = feature[field];
      if (!target) return [];
      const label = `Feature "${feature.id}": ${field}`;
      const { source, exportName, value } = valueExport(context, label, target);
      if (value !== 'object') throw new Error(`${label}: "${exportName}" in ${source} must export ${made}`);
      return [{ featureId: feature.id, source, exportName }];
    });

/** The local name a feature's views are imported as, in the pack entry and in `fe.ts` */
export const viewsBinding = (featureId: string) => `__views_${featureId}`;
export const viewEntries = featureObjects('views', 'the object defineViews returns (export const views = defineViews({ … }))');

/** The local name a feature's commands are imported as, in the pack entry and where their types are read */
export const commandsBinding = (featureId: string) => `__commands_${featureId}`;
export const commandEntries = featureObjects('commands', 'an object of commands (export const commands = { … } satisfies FeatureCommands)');

/** The local name a feature's projections are imported as, in the pack entry */
export const projectionsBinding = (featureId: string) => `__projections_${featureId}`;
export const projectionEntries = featureObjects('projections', 'the object defineProjections returns');
