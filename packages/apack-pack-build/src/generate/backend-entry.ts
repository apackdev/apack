/**
 * `pack-entry.ts`: what the pack registers in the backend.
 */
import { _declarationRevision, type PackFeature, packFeatures } from '@apackdev/pack-format';
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { _packEntityTypes, _packRanks, _packRelationRules, _packRelationTypes, _packRoles } from '@apackdev/sdk/framework';
import { contractTarget, eventContracts, sentEventTypes, valueExport } from './targets.ts';
import { HEADER, systemBinding, toImportPath } from './output.ts';
import { contentWriterEntries } from './content.ts';
import {
  artifactDefinitions,
  blockDefinitions,
  commandEntries,
  commandsBinding,
  migrationEntries,
  projectionEntries,
  projectionsBinding,
  stepDefinitionsFor,
  viewEntries,
  viewsBinding,
} from './contributions.ts';
import { hasRepositories } from './repositories.ts';
import { rowRulesLiteral } from './ears.ts';
import type { GenerationContext } from './context.ts';

export function generateBackendEntry(context: GenerationContext): string {
  const { manifest, root } = context;
  const features = packFeatures(manifest);
  const systemFeatures = features.filter((f) => f.system);
  // Every system's events are read, a system without a surface's too: an entry that lost them (annotated
  // a widened annotation on the default export would give the facade types nothing but `{ type: string }`
  for (const feature of systemFeatures) sentEventTypes(context, feature);

  const systemImports = systemFeatures
    .map((f) => `import ${systemBinding(f.id)} from '${toImportPath(root, f.system!.entry)}';`)
    .join('\n');

  // Routing comes from the compiled contract, never the machine's private handler inventory.
  const systemExpr = (f: PackFeature): string => {
    return `packSystem(${systemBinding(f.id)}, { incoming: ${dataLiteral(eventContracts(context)[f.id].system!.incoming)} })`;
  };

  const hookEntries = Object.entries(manifest.lifecycle ?? {}).map(([name, target]) => {
    const { source, exportName, value } = valueExport(context, `Boot hook "${name}"`, target);
    if (value !== 'function') throw new Error(`Boot hook "${name}": "${exportName}" in ${source} must export a function`);
    return { name, binding: `__lifecycle_${name}`, source, exportName };
  });
  const hooksImport = hookEntries
    .map(({ source, exportName, binding }) => `import { ${exportName} as ${binding} } from '${toImportPath(root, source)}';`)
    .join('\n');

  const writerEntries = contentWriterEntries(context);
  const views = viewEntries(context);
  const viewsImport = views
    .map(
      ({ featureId, source, exportName }) => `import { ${exportName} as ${viewsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    )
    .join('\n');
  const commandsImport = commandEntries(context)
    .map(
      ({ featureId, source, exportName }) =>
        `import { ${exportName} as ${commandsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    )
    .join('\n');
  const projectionsImport = projectionEntries(context)
    .map(
      ({ featureId, source, exportName }) =>
        `import { ${exportName} as ${projectionsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    )
    .join('\n');

  const featuresLiteral = features
    .map((f) => {
      const parts: string[] = [];
      if (f.designation) parts.push(`      designation: '${f.designation}'`);
      if (f.system) parts.push(`      system: ${systemExpr(f)}`);
      if (f.surface) parts.push(`      surface: { receives: ${dataLiteral(eventContracts(context)[f.id].surface!.receives)} }`);
      parts.push(
        `      services: [${Object.keys(f.services ?? {})
          .map((s) => `'${s}'`)
          .join(', ')}]`,
      );
      // JSON.parse preserves own __proto__ keys, which an object literal would treat as a prototype setter.
      if (f.settings) parts.push(`      settings: JSON.parse(${dataLiteral(JSON.stringify(f.settings))})`);
      if (f.views) parts.push(`      views: ${viewsBinding(f.id)}`);
      if (f.commands) parts.push(`      commands: ${commandsBinding(f.id)}`);
      if (f.projections) parts.push(`      projections: ${projectionsBinding(f.id)}`);
      return `    '${f.id}': {\n${parts.join(',\n')},\n    }`;
    })
    .join(',\n');
  const blocks = blockDefinitions(context);
  const artifacts = artifactDefinitions(context);
  const steps = stepDefinitionsFor(context, 'backend');
  const migrations = migrationEntries(context);
  // Validated Markdown articles embedded into the runtime registration

  // The machine each system was built from is typed by the contract the manifest names for its feature, and
  // nothing in either file says so: this asserts it where both are in scope.
  const contracted = systemFeatures.filter((f) => contractTarget(context, f, 'system'));
  const contractCheck =
    contracted.length === 0
      ? ''
      : `
// Each system's machine or @apackdev/state State is typed by the contract apack.json names for its feature — the one
// its facade publishes. A system built from some other contract compiles on its own, so a mismatch reads here as the
// sentence \`SystemMatchesContract\` returns, in place of the \`true\` the constraint asks for. Type-only: it leaves
// nothing behind in the pack's bundle. Exported because a local type nobody reads is what noUnusedLocals
// reports, and the assertion is the same either way.
type __ContractMatches<T extends true> = T;
export type __ContractChecks = {
${contracted.map((f) => `  '${f.id}': __ContractMatches<SystemMatchesContract<typeof ${systemBinding(f.id)}, __SystemContracts['${f.id}']>>;`).join('\n')}
};
`;

  return `${HEADER}
import type { PackRegistration } from '@apackdev/sdk/framework';
${contracted.length ? "import type { SystemMatchesContract } from '@apackdev/sdk/framework';\nimport type { SystemContracts as __SystemContracts } from './system-specs.ts';\n" : ''}${systemFeatures.length ? "import { packSystem } from '@apackdev/sdk/framework';\n" : ''}${hasRepositories(context) ? "import { repositories } from './repositories.ts';\n" : ''}
${systemImports}
import { featureServices, bindServices } from './services.ts';
${hooksImport}
${viewsImport}
${commandsImport}
${projectionsImport}
${writerEntries.map(([, path, exportName], i) => `import { ${exportName} as __contentWriter_${i} } from '${path}';`).join('\n')}
${migrations.imports.join('\n')}
${steps.imports.join('\n')}
${blocks.imports.join('\n')}
import { appliers } from './appliers.ts';
export { setCompiledDir } from './appliers.ts';



export const registration: PackRegistration = {
  id: '${manifest.id}',
  dependencies: ${dataLiteral(manifest.dependencies ?? {})},
  declarationRevision: '${_declarationRevision(manifest)}',
  features: {${featuresLiteral ? `\n${featuresLiteral},\n  ` : ''}},
  services: featureServices,
  bindServices,
${hasRepositories(context) ? '  repositories,' : ''}
${steps.literal ? `  steps: ${steps.literal},` : ''}
${artifacts ? `  artifacts: ${artifacts},` : ''}
${blocks.literal ? `  blocks: ${blocks.literal},` : ''}
${writerEntries.length > 0 ? `  contentWriters: { ${writerEntries.map(([entity], i) => `${propertyKey(entity)}: __contentWriter_${i}`).join(', ')} },` : ''}
  appliers,
${manifest.extensions?.settings ? `  settings: ${dataLiteral(manifest.extensions.settings)},` : ''}
  ears: {
    // Only this pack's own: EARS also names its dependencies' and the SDK's, which they register
    entities: ${dataLiteral(_packEntityTypes(manifest))},
    relKinds: ${dataLiteral(_packRelationTypes(manifest))},
    roles: ${dataLiteral(_packRoles(manifest))},
    rowRules: ${rowRulesLiteral(context)},
    relationRules: ${dataLiteral(_packRelationRules(manifest))},
    ranks: ${dataLiteral(_packRanks(manifest))},
  },
${hookEntries.length ? `  lifecycle: { ${hookEntries.map(({ name, binding }) => `${propertyKey(name, name)}: ${binding}`).join(', ')} },\n` : ''}${migrations.literal ? `  migrations: ${migrations.literal},` : ''}
};
${contractCheck}`;
}
