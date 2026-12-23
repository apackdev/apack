/**
 * `events.ts`: the typed sends.
 */
import { packFeatures } from '@apackdev/pack-format';
import { commandEntries, commandsBinding } from './contributions.ts';
import { contractsOf, depTypeImports } from './targets.ts';
import { HEADER, depAlias, toImportPath } from './output.ts';
import type { GenerationContext } from './context.ts';

/**
 * Surface id → the events that surface receives: what its own feature's system sends it, plus the inbox the
 * surface's `Contract` declares (`features[].surface.contract`). Only features that have a surface get a key: nothing can
 * receive an event sent to a feature that has none.
 *
 * Every dependency's surfaces and the host's are addressable with no declaration on this side — the receiver's
 * own `PackSurfaceEvents` says what it takes, as a system's `PackSystemEvents` does. Only the pack that owns a
 * surface widens what it receives, since only it can handle a new event, and only the declared half crosses:
 * what passes between a feature's own two halves is nobody else's to send.
 */
export function generateEvents(context: GenerationContext): string {
  const { manifest, root, depIds } = context;
  const features = packFeatures(manifest);
  const systemFeatures = features.filter((f) => f.system);
  const surfaceFeatures = features.filter((f) => f.surface);
  const hasSystems = systemFeatures.length > 0;

  // Each system's sent events, read from its spec: the one place they are declared
  const outgoingAliases = surfaceFeatures
    .filter((f) => f.system)
    .map((f) => `type __events_${f.id} = OutgoingEventsOf<__SystemContracts['${f.id}']>;`)
    .join('\n');
  // Each surface's declared contract, from the leaf module apack.json names — never the surface module itself,
  // whose machine imports cycle back through this file
  const contracts = contractsOf(context, surfaceFeatures, 'surface');
  const acceptsImports = [...contracts]
    .map(([id, contract]) => `import type { ${contract.exportName} as __contract_${id} } from '${toImportPath(root, contract.source)}';`)
    .join('\n');
  const acceptsAliases = surfaceFeatures
    .flatMap((f) =>
      contracts.has(f.id)
        ? [
            `type __accepts_${f.id} = SurfaceInboxOf<__contract_${f.id}>;`,
            `type __public_${f.id} = PublicSurfaceInboxOf<__contract_${f.id}>;`,
          ]
        : [`type __accepts_${f.id} = never;`, `type __public_${f.id} = never;`],
    )
    .join('\n');
  // A surface receives what its own feature's system sends it, and whatever it declares anyone else may send
  const entries = surfaceFeatures
    .map((f) => {
      const ownSystem = systemFeatures.some((s) => s.id === f.id) ? [`__events_${f.id}`] : [];
      return `  '${f.id}': ${[...ownSystem, `__accepts_${f.id}`].join(' | ')};`;
    })
    .join('\n');
  const systemEntries = systemFeatures.map((f) => `  '${f.id}': IncomingOnlyEventsOf<__SystemContracts['${f.id}']>;`).join('\n');
  const commands = commandEntries(context);
  const commandsImports = commands
    .map(
      ({ featureId, source, exportName }) =>
        `import type { ${exportName} as ${commandsBinding(featureId)} } from '${toImportPath(root, source)}';`,
    )
    .join('\n');
  const askEntries = features
    .filter((f) => f.system || f.commands)
    .map((f) => {
      const system = f.system ? [`ContractAsks<__SystemContracts['${f.id}']>`] : [];
      const own = f.commands ? [`CommandAsks<typeof ${commandsBinding(f.id)}>`] : [];
      return `  '${f.id}': ${[...system, ...own].join(' & ')};`;
    })
    .join('\n');
  const pack = `'${manifest.id}'`;
  const depSurfaces = depTypeImports(context, 'PackSurfaceEvents');
  const depSystems = depTypeImports(context, 'PackSystemEvents');
  const depAsks = depTypeImports(context, 'PackSystemAsks');
  // Every map keyed by ref; the maps pack code sends with name the pack's own features by bare id instead (`WithOwnNames`)
  const qualifiedSurfaces = [
    `Qualified<${pack}, OwnSurfaceEvents>`,
    ...depIds.map((depId) => `Qualified<'${depId}', ${depAlias(depId, 'PackSurfaceEvents')}>`),
    'HostSurfaceEvents',
  ].join(' & ');
  const qualifiedSystems = [
    `Qualified<${pack}, PackSystemEvents>`,
    ...depIds.map((depId) => `Qualified<'${depId}', ${depAlias(depId, 'PackSystemEvents')}>`),
    'HostSystemEvents',
  ].join(' & ');
  const qualifiedAsks = [
    `Qualified<${pack}, PackSystemAsks>`,
    ...depIds.map((depId) => `Qualified<'${depId}', ${depAlias(depId, 'PackSystemAsks')}>`),
    'HostSystemAsks',
  ].join(' & ');
  return `${HEADER}
import { defineEvents${commands.length > 0 ? ', type CommandAsks' : ''}, type ContractAsks, type HostSurfaceEvents, type HostSystemAsks, type HostSystemEvents, type IncomingOnlyEventsOf${outgoingAliases ? ', type OutgoingEventsOf' : ''}${contracts.size > 0 ? ', type SurfaceInboxOf, type PublicSurfaceInboxOf' : ''}, type Qualified, type WithOwnNames } from '@apackdev/sdk/events';
${hasSystems ? `import type { SystemContracts as __SystemContracts } from './system-specs.ts';\n` : ''}${acceptsImports ? `${acceptsImports}\n` : ''}${commandsImports ? `${commandsImports}\n` : ''}${[...depSurfaces.imports, ...depSystems.imports, ...depAsks.imports].join('\n')}
${[outgoingAliases, acceptsAliases].filter(Boolean).join('\n')}

/**
 * Surface id → the events that surface receives: its own feature's system's, and every audience of the inbox its
 * contract declares. This pack's own sends are checked against it, so a sibling may send the \`pack\` half.
 */
export type OwnSurfaceEvents = {
${entries}
};

/**
 * Feature id → the \`public\` half of the inbox this pack's surface declares (dependents name it
 * \`${manifest.id}/<feature>\`). Neither its own system's events nor its \`pack\` audience are here: the first is
 * between the two halves of one feature, the second between this pack's features. What is left is what a dependent
 * pack may send, and it mirrors \`PackSystemEvents\`.
 */
export type PackSurfaceEvents = {
${surfaceFeatures.map((f) => `  '${f.id}': __public_${f.id};`).join('\n')}
};

/** Feature id → the events this pack's system for that feature receives (dependents name it \`${manifest.id}/<feature>\`). */
export type PackSystemEvents = {
${systemEntries}
};

/** Feature id → the asks this pack answers for that feature, by its system or as a command, by name (dependents name it \`${manifest.id}/<feature>\`). */
export type PackSystemAsks = {
${askEntries}
};

/**
 * Every surface this pack's code can send to, by ref: its own, its dependencies' and the host's. A surface owned
 * elsewhere takes the inbox its own pack declares — a pack widens only its own. Actions (\`services.emitter\`)
 * send with it.
 */
export type QualifiedSurfaceEvents = ${qualifiedSurfaces};

/** Every system this pack's code can send to, by ref: its own, its dependencies' and the host's. */
export type QualifiedSystemEvents = ${qualifiedSystems};

/** The surfaces this pack's code sends to: \`QualifiedSurfaceEvents\`, with its own named by feature id instead of ref */
export type SendableSurfaceEvents = WithOwnNames<${pack}, QualifiedSurfaceEvents>;

/** The systems this pack's code sends to: \`QualifiedSystemEvents\`, with its own named by feature id instead of ref */
export type SendableSystemEvents = WithOwnNames<${pack}, QualifiedSystemEvents>;

/** Every system this pack's code can ask, by ref, with the asks each answers: its own, its dependencies' and the host's. */
export type QualifiedSystemAsks = ${qualifiedAsks};

/** The systems this pack's code asks: \`QualifiedSystemAsks\`, with its own named by feature id instead of ref */
export type SendableSystemAsks = WithOwnNames<${pack}, QualifiedSystemAsks>;

export const { broadcast, sendToWindow, sendToSurface, tell, ask } = /*#__PURE__*/ defineEvents<SendableSurfaceEvents, SendableSystemEvents, SendableSystemAsks>('${manifest.id}');
`;
}
