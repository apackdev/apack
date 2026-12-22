/**
 * `content-runtime.ts`, `appliers.ts` and `workers.ts`: how the pack's compiled content is applied.
 */
import { dataLiteral, propertyKey } from '../code-literals.ts';
import { _declarationRevision } from '@apackdev/pack-format';
import { _packEntityTypes, _packRanks, _packRelationRules, _packRelationTypes, _packRoles } from '@apackdev/sdk/framework';
import { formatEntities } from '../content/items.ts';
import { SDK_ENTITIES } from '@apackdev/sdk/types';
import { resolveContentSources, type ResolvedContentSource } from '../content/resolve.ts';
import { repositoryEntries } from './repositories.ts';
import { HEADER, WORKERS_DIR, toIdentifier, toImportPath } from './output.ts';
import { packRegistry, rowRulesLiteral } from './ears.ts';
import { valueExport } from './targets.ts';
import type { GenerationContext } from './context.ts';

const COMPILED_DIR_ACCESSORS = `let _compiledDir = '';
export function setCompiledDir(dir: string): void { _compiledDir = dir; }
export function getCompiledDir(): string {
  if (!_compiledDir) throw new Error('compiledDir not initialized — pack loader must call setCompiledDir()');
  return _compiledDir;
}
`;

/**
 * The SDK appliers of the specialty content keys, each as the factory to call and the options it is given
 * besides the entry's own `onUserEdit` — which the caller merges in, since it is the manifest's to say and
 * not this table's.
 */
const SPECIALTY_APPLIERS: Record<string, { factory: string; options: Record<string, unknown> }> = {
  actions: { factory: 'createFormatApplier', options: { key: 'actions', entities: ['Action'], identity: ['label'] } },
  prompts: { factory: 'createFormatApplier', options: { key: 'prompts', entities: ['Prompt'], identity: ['label'] } },
  flows: { factory: 'createFlowApplier', options: {} },
  documents: { factory: 'createDocumentsApplier', options: {} },
  commands: { factory: 'createCommandsApplier', options: {} },
};

/**
 * The pack's content runtime (entity types, relation kinds, repositories, content writers), what applying its
 * entity types needs outside the app. \`apack pack build\` bundles it into dist/build/content-runtime.mjs for
 * dependents' unit tests; the pack's own tests import it from #generated/content-runtime.
 */
export function generateContentRuntime(context: GenerationContext): string {
  const { manifest } = context;
  const repositories = repositoryEntries(context);
  const hooks = contentWriterEntries(context);
  return `${HEADER}
import type { ContentRuntime } from '@apackdev/sdk/framework';
${repositories.map(([name, path, exportName]) => `import { ${exportName} as __repo_${name} } from '${path}';`).join('\n')}
${hooks.map(([, path, exportName], i) => `import { ${exportName} as __contentWriter_${i} } from '${path}';`).join('\n')}

export const contentRuntime: ContentRuntime = {
  id: ${dataLiteral(manifest.id)},
  declarationRevision: ${dataLiteral(_declarationRevision(manifest))},
  entities: ${dataLiteral(_packEntityTypes(manifest))},
  relKinds: ${dataLiteral(_packRelationTypes(manifest))},
  roles: ${dataLiteral(_packRoles(manifest))},
  rowRules: ${rowRulesLiteral(context)},
  relationRules: ${dataLiteral(_packRelationRules(manifest))},
  ranks: ${dataLiteral(_packRanks(manifest))},
  repositories: { ${repositories.map(([name]) => `${propertyKey(name, name)}: __repo_${name}`).join(', ')} },
  contentWriters: { ${hooks.map(([entity], i) => `${propertyKey(entity)}: __contentWriter_${i}`).join(', ')} },
};
`;
}

export function generateAppliers(context: GenerationContext): string {
  const { manifest, root } = context;
  const entityNames = new Set(packRegistry(context).entities.keys());
  const applierImports = new Set<string>();
  const packImports: string[] = [];
  const registrations: string[] = [];

  // This pack's own formats are checked whether or not a source uses them: dependents may
  for (const [name, format] of Object.entries(manifest.content?.formats ?? {})) {
    for (const entity of formatEntities(format)) {
      if (!entityNames.has(entity)) {
        throw new Error(`Content format "${name}": entity "${entity}" isn't declared by this pack, its dependencies or the SDK`);
      }
    }
  }

  /** A pack module's `apply`, registered under the content key */
  const packApplier = (key: string, applier: string) => {
    const importName = `__applier_${toIdentifier(key)}`;
    packImports.push(`import { apply as ${importName} } from '${toImportPath(root, applier)}';`);
    registrations.push(`{ key: ${dataLiteral(key)}, apply: ${importName} }`);
  };

  for (const [key, source] of Object.entries(resolvedContentSources(context))) {
    if (source.kind === 'applier') {
      packApplier(key, source.applier);
      continue;
    }

    /**
     * The declared commands apply as ordinary Document content, so removal, offers and the three-way
     * merge are the machinery every other entry uses — there is no second path for a command.
     */
    if (source.kind === 'declared') {
      applierImports.add('createFormatApplier');
      const options = {
        key,
        entities: [SDK_ENTITIES.Document],
        identity: ['name'],
        ...(source.onUserEdit && { onUserEdit: source.onUserEdit }),
      };
      registrations.push(`createFormatApplier(${dataLiteral(options)})`);
      continue;
    }

    if (source.kind === 'specialty') {
      const specialty = SPECIALTY_APPLIERS[key]!;
      applierImports.add(specialty.factory);
      const options = { ...specialty.options, ...(source.onUserEdit && { onUserEdit: source.onUserEdit }) };
      // A factory with a fixed key (`createFlowApplier()`, the document appliers) takes no options at all
      // when the entry declares none, which is most packs
      registrations.push(`${specialty.factory}(${Object.keys(options).length > 0 ? dataLiteral(options) : ''})`);
      continue;
    }

    const { format } = source;
    for (const entity of formatEntities(format)) {
      if (!entityNames.has(entity)) {
        throw new Error(
          `Content "${key}": format "${source.formatRef}" writes entity "${entity}", which isn't declared by this pack, its dependencies or the SDK`,
        );
      }
    }
    if (source.applier) {
      packApplier(key, source.applier);
      continue;
    }

    applierImports.add('createFormatApplier');
    const options = {
      key,
      entities: formatEntities(format),
      ...(format.identity && { identity: format.identity }),
      ...(format.tree?.relKind && { relKind: format.tree.relKind }),
      ...(format.media && { media: true }),
      ...(source.onUserEdit && { onUserEdit: source.onUserEdit }),
    };
    registrations.push(`createFormatApplier(${dataLiteral(options)})`);
  }

  if (registrations.length === 0) {
    return `${HEADER}\nimport type { ContentApplier } from '@apackdev/sdk/utils';\n\n${COMPILED_DIR_ACCESSORS}\n/** The pack's appliers, which its registration carries */\nexport const appliers: ContentApplier[] = [];\n`;
  }

  return `${HEADER}
${applierImports.size > 0 ? `import { ${Array.from(applierImports).join(', ')} } from '@apackdev/sdk/content';` : ''}
import { importCompiledContent, type ContentApplier, type ApplyResult, type ContentSelection } from '@apackdev/sdk/utils';
${packImports.join('\n')}

${COMPILED_DIR_ACCESSORS}
/** The pack's appliers, one per content key, which its registration carries */
export const appliers: ContentApplier[] = [
${registrations.map((registration) => `  ${registration},`).join('\n')}
];

export { importCompiledContent };
export type { ApplyResult, ContentSelection };
export type { ImportMode } from '@apackdev/sdk/utils';
`;
}

/**
 * `workerPath(name)`, where `apack pack build` put each `build.workers` entry. The loader hands the runtime its
 * content directory (`setCompiledDir`), and the workers sit beside it under the same runtime directory.
 */
export function generateWorkers(context: GenerationContext): string {
  const { manifest } = context;
  const names = Object.keys(manifest.build?.workers ?? {});
  if (names.length === 0) return '';
  return `${HEADER}
import * as path from 'node:path';
import { getCompiledDir } from './appliers.ts';

/** The pack's worker entries, by the names \`apack.json\` \`build.workers\` gives them */
export const WORKER_NAMES = ${JSON.stringify(names)} as const;
export type WorkerName = (typeof WORKER_NAMES)[number];

/** The bundled file of the worker \`name\`, for \`new Worker(...)\` or a child process */
export function workerPath(name: WorkerName): string {
  return path.join(path.dirname(getCompiledDir()), '${WORKERS_DIR}', \`\${name}.cjs\`);
}
`;
}

/** `content.sources` resolved against this pack's formats and its dependencies' (compiler modules aren't loaded here) */
function resolvedContentSources(context: GenerationContext): Record<string, ResolvedContentSource> {
  const { depSnapshots, manifest, root } = context;
  const dependencies = new Map([...depSnapshots].map(([id, snap]) => [id, { manifest: snap.manifest }]));
  return resolveContentSources(manifest, root, dependencies);
}

/** [entity, source module specifier, export name] of each content writer the manifest declares */
export function contentWriterEntries(context: GenerationContext): [string, string, string][] {
  const { manifest, root } = context;
  return Object.entries(manifest.content?.writers ?? {}).map(([entity, target]) => {
    const { source, exportName } = valueExport(context, `A content writer for "${entity}"`, target);
    return [entity, toImportPath(root, source), exportName] as [string, string, string];
  });
}
