// What a pack's backend registers with the app: the facts its manifest states, and the code its definition holds for them.
import type { AnyFeature } from '../define/feature.ts';
import type { Migration, Pack } from '../define/pack.ts';
import type { FeatureManifest, PackManifest } from './pack-manifest.ts';
import type { PackEARS, PackFeature, PackMigration, PackRegistration } from './pack-registration.ts';

/**
 * Throws, naming the place, when the two don't hold the same names: a manifest is what the app was told of the pack before
 * its code ran, so code it doesn't mention is as wrong as code that isn't there.
 */
export function registrationOf({ definition }: Pack, manifest: PackManifest): PackRegistration {
  const { id } = manifest;
  if (definition.id !== id) throw new Error(`The code of pack "${definition.id}" came with the manifest of "${id}"`);
  const inBoth = <T>(at: string, declared: Names, code: Readonly<Record<string, T>> | undefined): Array<[string, T]> => {
    const names = declared ? (Array.isArray(declared) ? (declared as readonly string[]) : Object.keys(declared)) : [];
    const held = Object.keys(code ?? {});
    const missing = names.find((name) => !held.includes(name));
    if (missing !== undefined) throw new Error(`Pack "${id}" says it has ${at}.${missing}, and its code doesn't. Build it again`);
    const extra = held.find((name) => !names.includes(name));
    if (extra !== undefined) throw new Error(`Pack "${id}" has ${at}.${extra}, and doesn't say so. Build it again`);
    return names.map((name) => [name, code![name]!]);
  };
  const features = inBoth('features', manifest.features, definition.features).map(([featureId, { definition: feature }]) => {
    const declared = manifest.features[featureId]!;
    inBoth(`features.${featureId}`, offersOf(declared), offersOf(feature));
    return {
      featureId,
      feature,
      declared,
      inBoth: <T>(part: string, declared: Names, code: Readonly<Record<string, T>> | undefined) =>
        inBoth(`features.${featureId}.${part}`, declared, code),
    };
  });
  const migrations = (line: 'pack' | 'app') =>
    migrationsOf(inBoth(`migrations.${line}`, manifest.migrations?.[line], definition.migrations?.[line]));

  return {
    id,
    features: Object.fromEntries(
      features.map(({ featureId, feature, declared, inBoth }) => [featureId, featureRegistration(feature, declared, inBoth)]),
    ),
    services: Object.fromEntries(
      features.flatMap(({ feature, declared, inBoth }) => inBoth('services', declared.services, feature.services)),
    ),
    ears: _packEARS(manifest),
    lifecycle: {
      ...(definition.onInit && { onInit: definition.onInit }),
      ...(definition.onShutdown && { onShutdown: definition.onShutdown }),
    },
    migrations: { pack: migrations('pack'), app: migrations('app') },
    steps: Object.fromEntries(features.flatMap(({ feature, declared, inBoth }) => inBoth('steps', declared.steps, feature.steps))),
    blocks: features.flatMap(({ feature, declared, inBoth }) =>
      inBoth('blocks', declared.blocks, feature.blocks).map(([type, { kind = 'display', generateAsideText }]) => ({
        type,
        kind,
        ...(generateAsideText && { be: { generateAsideText } }),
      })),
    ),
    scripts: manifest.scripts,
    flows: inBoth('flows', idsOf(manifest.flows), byId(definition.flows)).map(([, flow]) => flow),
    contentWriters: Object.fromEntries(inBoth('contentWriters', manifest.contentWriters, definition.contentWriters)),
  };
}

/** Names as a manifest states them: a list, or the keys of what it says about each */
type Names = readonly string[] | Readonly<Record<string, unknown>> | undefined;
type InBoth = <T>(part: string, declared: Names, code: Readonly<Record<string, T>> | undefined) => Array<[string, T]>;

const idsOf = (items: ReadonlyArray<{ id: string }> = []) => items.map(({ id }) => id);
/** What a feature has for the whole window, by name */
const offersOf = ({ search, attention }: { search?: unknown; attention?: unknown }) => ({
  ...(search ? { search } : {}),
  ...(attention ? { attention } : {}),
});
const byId = <T extends { id: string }>(items: readonly T[] = []) => Object.fromEntries(items.map((item) => [item.id, item]));

function featureRegistration(feature: AnyFeature['definition'], declared: FeatureManifest, inBoth: InBoth): PackFeature {
  const views = inBoth('views', declared.views, feature.views);
  const commands = inBoth('commands', declared.commands, feature.commands);
  const projections = inBoth('projections', declared.projections, feature.projections);
  const { system, search, attention } = feature;
  // The window asks for the one as for any command, and follows the other as any view
  if (search) commands.push(['search', search]);
  if (attention) views.push(['attention', attention]);
  return {
    ...(declared.designation && { designation: declared.designation }),
    ...(system && { system }),
    // Each command as its author wrote it: whether it is `async` says how it writes
    ...(commands.length > 0 && { commands: Object.fromEntries(commands.map(([name, run]) => [name, { run }])) }),
    ...(declared.surface && { surface: true }),
    services: declared.services ?? [],
    ...(views.length > 0 && { views: Object.fromEntries(views) }),
    ...(projections.length > 0 && { projections: Object.fromEntries(projections) }),
    ...(declared.flowEvents && { flowEvents: declared.flowEvents }),
  };
}

const migrationsOf = (migrations: Array<[string, Migration]>): PackMigration[] =>
  migrations.map(([target, { description, up }]) => ({ target, description, up }));

/** The data a pack keeps, from its manifest alone: what a tool that opens the database without the pack's code has to know of it too */
export function _packEARS(manifest: Pick<PackManifest, 'features'>): PackEARS {
  const features: readonly FeatureManifest[] = Object.values(manifest.features);
  const entities = features.flatMap((feature) => Object.entries(feature.entities ?? {}));
  const relations = features.flatMap((feature) => Object.entries(feature.relations ?? {}));
  /** As `EARS.RelKind.CITES` and `EARS.RoleKind.DAILY` name them */
  const constants = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name.toUpperCase(), name]));
  return {
    entities: Object.fromEntries(entities.map(([type]) => [type, type])),
    relKinds: constants(relations.map(([kind]) => kind)),
    roles: constants(features.flatMap((feature) => feature.roles ?? [])),
    rowRules: Object.fromEntries(entities.map(([type, { defaults: _defaults, ...rules }]) => [type, rules])),
    relationRules: Object.fromEntries(relations),
    ranks: Object.assign({}, ...features.map((feature) => feature.ranks ?? {})),
    defaults: Object.fromEntries(entities.flatMap(([type, { defaults }]) => (defaults ? [[type, defaults]] : []))),
  };
}
