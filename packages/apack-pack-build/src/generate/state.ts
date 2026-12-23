/**
 * `state.ts`, `state-fe.ts` and `system-specs.ts`: the machines' types.
 */
import { type PackFeature, packFeatures } from '@apackdev/pack-format';
import { HOST_SURFACE_EVENT_TYPES, HOST_SYSTEM_EVENT_TYPES } from '@apackdev/sdk/events';
import { _parseModuleReference } from '@apackdev/sdk/framework';
import { commandEntries, commandsBinding, viewEntries, viewsBinding } from './contributions.ts';
import { contractsOf, depTypeImports } from './targets.ts';
import { HEADER, depAlias, toIdentifier, toImportPath } from './output.ts';
import type { GenerationContext } from './context.ts';

/**
 * `@apackdev/state` network binding (`#generated/state`): flat concrete `PackNet` and `state = forNet<PackNet>(resolve)`.
 *
 * Backend- and frontend-safe (zero Vue imports). Also owns `PackViews` so `pack-types.ts` can publish views to
 * dependent packs without dragging Vue into backend or facade bundles.
 */
export function generateState(context: GenerationContext): string {
  const { manifest, depIds, depSnapshots, depsWithViews, root } = context;
  const features = packFeatures(manifest);
  const systemFeatures = features.filter((f) => f.system);
  const surfaceFeatures = features.filter((f) => f.surface);
  const views = viewEntries(context);
  const commands = commandEntries(context);
  const systemContracts = contractsOf(context, systemFeatures, 'system');
  const surfaceContracts = contractsOf(context, surfaceFeatures, 'surface');

  // Collect dependency features from each dependency's snapshot manifest so PackNet carries flat concrete keys
  // rather than mapped-type intersections over Qualified<...>.
  const depSystems: Array<{ depId: string; featureId: string; asksAlias: string }> = [];
  const depSurfaces: Array<{ depId: string; featureId: string }> = [];
  const depViews: Array<{ depId: string; featureId: string }> = [];
  const depsNeedingSystemEvents = new Set<string>();
  const depsNeedingSurfaceEvents = new Set<string>();

  for (const depId of depIds) {
    const depFeatures = packFeatures(depSnapshots.get(depId)!.manifest);
    for (const f of depFeatures) {
      if (f.system || f.commands) {
        depsNeedingSystemEvents.add(depId);
        depSystems.push({ depId, featureId: f.id, asksAlias: depAlias(depId, `asks_${toIdentifier(f.id)}`) });
      }
      if (f.surface) {
        depsNeedingSurfaceEvents.add(depId);
        depSurfaces.push({ depId, featureId: f.id });
      }
      if (f.views) {
        depViews.push({ depId, featureId: f.id });
      }
    }
  }

  const depSysIds = [...depsNeedingSystemEvents];
  const depSurfIds = [...depsNeedingSurfaceEvents];
  const depSystemEventImports = depSysIds.length ? depTypeImports(context, 'PackSystemEvents', depSysIds) : { imports: [], aliases: [] };
  const depSystemAskImports = depSysIds.length ? depTypeImports(context, 'PackSystemAsks', depSysIds) : { imports: [], aliases: [] };
  const depSurfaceEventImports = depSurfIds.length
    ? depTypeImports(context, 'PackSurfaceEvents', depSurfIds)
    : { imports: [], aliases: [] };
  const depViewImports = depsWithViews.length ? depTypeImports(context, 'PackViews', depsWithViews) : { imports: [], aliases: [] };

  /** What answers an ask of a feature: its system, as its contract declares, and its commands */
  const answers = (f: PackFeature) => [
    ...(systemContracts.has(f.id) ? [`ContractAsks<__SystemContracts['${f.id}']>`] : []),
    ...(f.commands ? [`CommandAsks<typeof ${commandsBinding(f.id)}>`] : []),
  ];
  const ownSystemAskAliases = features
    .filter((f) => answers(f).length > 0)
    .map((f) => `type __sys_asks_${toIdentifier(f.id)} = NormalizeAsks<${answers(f).join(' & ')}>;`);

  const depSystemAskAliases = depSystems.map(
    ({ depId, featureId, asksAlias }) =>
      `type ${asksAlias} = NormalizeAsks<__Entry<${depAlias(depId, 'PackSystemAsks')}, '${featureId}', {}>>;`,
  );

  const usesEntry = depSystems.length > 0 || depSurfaces.length > 0 || depViews.length > 0;
  const usesSystemContracts = systemContracts.size > 0 || surfaceFeatures.some((f) => f.system);
  const usesIncomingOnly = systemContracts.size > 0;
  const usesContractAsks = systemContracts.size > 0;
  const usesNormalizeAsks = ownSystemAskAliases.length > 0 || depSystems.length > 0;
  const usesOutgoing = surfaceFeatures.some((f) => f.system);
  const usesSurfaceInbox = surfaceContracts.size > 0;
  const usesNetViews = views.length > 0 || depViews.length > 0;

  const sdkEventTypes = [
    ...(commands.length > 0 ? ['CommandAsks'] : []),
    ...(usesContractAsks ? ['ContractAsks'] : []),
    'HostSurfaceEvents',
    'HostSystemAsksOf',
    'HostSystemEvents',
    ...(usesIncomingOnly ? ['IncomingOnlyEventsOf'] : []),
    ...(usesNormalizeAsks ? ['NormalizeAsks'] : []),
    ...(usesOutgoing ? ['OutgoingEventsOf'] : []),
    ...(usesSurfaceInbox ? ['SurfaceInboxOf'] : []),
  ];

  const hostSystemKeys = Object.keys(HOST_SYSTEM_EVENT_TYPES);
  const hostSurfaceKeys = Object.keys(HOST_SURFACE_EVENT_TYPES);

  const ownSystemEntries = features
    .filter((f) => f.system || f.commands)
    .map((f) => {
      const events = systemContracts.has(f.id) ? `IncomingOnlyEventsOf<__SystemContracts['${f.id}']>` : 'never';
      return `    '${f.id}': { events: ${events}; asks: ${answers(f).length > 0 ? `__sys_asks_${toIdentifier(f.id)}` : '{}'} };`;
    });
  const depSystemEntries = depSystems.map(
    ({ depId, featureId, asksAlias }) =>
      `    '${depId}/${featureId}': { events: Exclude<__Entry<${depAlias(depId, 'PackSystemEvents')}, '${featureId}', never>, { type: keyof ${asksAlias} & string }>; asks: ${asksAlias} };`,
  );
  const hostSystemEntries = hostSystemKeys.map(
    (key) => `    '${key}': { events: HostSystemEvents['${key}']; asks: HostSystemAsksOf<'${key}'> };`,
  );

  const ownSurfaceEntries = surfaceFeatures.map((f) => {
    const parts: string[] = [];
    if (f.system) parts.push(`OutgoingEventsOf<__SystemContracts['${f.id}']>`);
    if (surfaceContracts.has(f.id)) parts.push(`SurfaceInboxOf<__surface_contract_${toIdentifier(f.id)}>`);
    return `    '${f.id}': { events: ${parts.length > 0 ? parts.join(' | ') : 'never'} };`;
  });
  const depSurfaceEntries = depSurfaces.map(
    ({ depId, featureId }) =>
      `    '${depId}/${featureId}': { events: __Entry<${depAlias(depId, 'PackSurfaceEvents')}, '${featureId}', never> };`,
  );
  const hostSurfaceEntries = hostSurfaceKeys.map((key) => `    '${key}': { events: HostSurfaceEvents['${key}'] };`);

  const ownViewEntries = views.map(({ featureId }) => `    '${featureId}': NetViews<PackViews['${featureId}']>;`);
  const depViewEntries = depViews.map(
    ({ depId, featureId }) => `    '${depId}/${featureId}': NetViews<__Entry<${depAlias(depId, 'PackViews')}, '${featureId}', {}>>;`,
  );

  const allSystemEntries = [...ownSystemEntries, ...depSystemEntries, ...hostSystemEntries];
  const allSurfaceEntries = [...ownSurfaceEntries, ...depSurfaceEntries, ...hostSurfaceEntries];
  const allViewEntries = [...ownViewEntries, ...depViewEntries];

  const imports = [
    "import { forNet } from '@apackdev/state';",
    `import type { ${sdkEventTypes.join(', ')} } from '@apackdev/sdk/events';`,
    ...(usesNetViews ? ["import type { NetViews } from '@apackdev/sdk/framework';"] : []),
    ...(usesSystemContracts ? ["import type { SystemContracts as __SystemContracts } from './system-specs.ts';"] : []),
    ...[...surfaceContracts].map(
      ([id, contract]) =>
        `import type { ${contract.exportName} as __surface_contract_${toIdentifier(id)} } from '${toImportPath(root, contract.source)}';`,
    ),
    ...views.map(
      ({ featureId, source, exportName }) =>
        `import type { ${exportName} as ${viewsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    ),
    ...commands.map(
      ({ featureId, source, exportName }) =>
        `import type { ${exportName} as ${commandsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    ),
    ...depSystemEventImports.imports,
    ...depSystemAskImports.imports,
    ...depSurfaceEventImports.imports,
    ...depViewImports.imports,
  ];

  const helpers = [
    ...(usesEntry ? ['type __Entry<M, K extends string, Fallback> = K extends keyof M ? M[K] : Fallback;'] : []),
    ...ownSystemAskAliases,
    ...depSystemAskAliases,
  ];

  const packViewsBlock =
    views.length > 0
      ? `\n/** Feature id → the views it declares (apack.json \`features.<id>.views\`). */\nexport type PackViews = {\n${views.map(({ featureId }) => `  '${featureId}': typeof ${viewsBinding(featureId)};`).join('\n')}\n};\n`
      : '';

  const viewsBlock = allViewEntries.length > 0 ? `  views: {\n${allViewEntries.join('\n')}\n  };` : '  views: {};';

  return `${HEADER}
${imports.join('\n')}
${helpers.length > 0 ? `\n${helpers.join('\n')}\n` : ''}${packViewsBlock}
/**
 * The network this pack's \`@apackdev/state\` machines address: own features by bare id (resolved to
 * \`${manifest.id}/<id>\` at runtime), dependency and host features by qualified \`<packId>/<featureId>\` ref.
 */
export interface PackNet {
  systems: {
${allSystemEntries.join('\n')}
  };
  surfaces: {
${allSurfaceEntries.join('\n')}
  };
${viewsBlock}
}

/**
 * Define a \`@apackdev/state\` machine bound to this pack's \`PackNet\`.
 * Bare names resolve to \`${manifest.id}/<name>\`; qualified \`<pack>/<feature>\` names pass through unchanged.
 */
export const state: ReturnType<typeof forNet<PackNet>> = /*#__PURE__*/ forNet<PackNet>((name) => (name.includes('/') ? name : \`${manifest.id}/\${name}\`));
`;
}

/**
 * `@apackdev/state/vue` frontend binding (`#generated/state-fe`): `PackSurfaces` and
 * `{ provide, useState } = vueBinding<PackSurfaces>(resolve)`.
 *
 * Frontend-only (imports `@apackdev/state/vue`, which pulls `@vue/runtime-core` and is rejected from backend
 * bundles). Emitted only when the pack declares at least one surface. Type-only imports of each surface's
 * `state` module keep runtime code out of the facade.
 */
export function generateStateFe(context: GenerationContext): string {
  const { manifest, root } = context;
  const surfaceFeatures = packFeatures(manifest).filter((f) => f.surface);
  if (!surfaceFeatures.length) return '';

  const surfaceImports: string[] = [];
  const surfaceEntries: string[] = [];
  for (const feature of surfaceFeatures) {
    const parsed = _parseModuleReference(feature.surface!.state, `features.${feature.id}.surface.state`, 'default');
    const binding = `__surface_${toIdentifier(feature.id)}`;
    const from = `'${toImportPath(root, parsed.source)}'`;
    surfaceImports.push(
      parsed.exportName === 'default'
        ? `import type ${binding} from ${from};`
        : `import type { ${parsed.exportName} as ${binding} } from ${from};`,
    );
    surfaceEntries.push(`  '${feature.id}': typeof ${binding};`);
  }

  return `${HEADER}
import type { AnyState } from '@apackdev/state';
import { vueBinding } from '@apackdev/state/vue';
${surfaceImports.join('\n')}

interface __RawPackSurfaces {
${surfaceEntries.join('\n')}
}

/**
 * Every \`@apackdev/state\` top-level surface this pack declares, keyed by bare feature id (resolved to
 * \`${manifest.id}/<id>\` at runtime).
 */
export type PackSurfaces = {
  [K in keyof __RawPackSurfaces as __RawPackSurfaces[K] extends AnyState ? K : never]: Extract<__RawPackSurfaces[K], AnyState>;
};

const __binding = /*#__PURE__*/ vueBinding<PackSurfaces>(
  (name) => (name.includes('/') ? name : \`${manifest.id}/\${name}\`),
);

/** Provides the window's \`@apackdev/state\` system to this pack's Vue components. */
export const provide = __binding.provide;

/**
 * Vue binding for this pack's \`@apackdev/state\` surfaces and their started children.
 * Bare surface names resolve to \`${manifest.id}/<name>\`; qualified \`<pack>/<feature>\` names pass through unchanged.
 */
export const useState = __binding.useState;
`;
}

/** The events each system receives and sends, from its spec; type-only, so facades carry no machines or contexts */
export function generateSystemSpecs(context: GenerationContext): string {
  const { manifest, root } = context;
  const systemFeatures = packFeatures(manifest).filter((f) => f.system);
  if (!systemFeatures.length) return '';
  const contracts = contractsOf(context, systemFeatures, 'system');
  const imports = [...contracts]
    .map(
      ([id, contract]) =>
        `import type { ${contract.exportName} as __system_contract_${id} } from '${toImportPath(root, contract.source)}';`,
    )
    .join('\n');
  const entries = systemFeatures.map((f) => `  '${f.id}': ${contracts.has(f.id) ? `__system_contract_${f.id}` : 'never'};`).join('\n');
  return `${HEADER}
// Type-only: #generated/events reads each system's incoming and outgoing events from its feature's contract, by
// feature id. It imports the contracts and never the system modules — those import #generated/events themselves,
// so reading them here would put the machine in front of the file that describes it.
${imports}

export type SystemContracts = {
${entries}
};
`;
}
