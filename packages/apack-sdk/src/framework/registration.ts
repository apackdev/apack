// What a pack's backend registers with the app: the facts its manifest states, and the code its definition holds for them.
import type { AnyFeature } from '../define/feature.ts';
import type { Migration, Pack } from '../define/pack.ts';
import type { StepDefinition } from '../steps/types.ts';
import type { FeatureManifest, PackManifest, SettingsManifest } from './pack-manifest.ts';
import type { SettingsDefinition } from './settings-definition.ts';
import type { PackEARS, PackFeature, PackMigration, PackRegistration } from './pack-registration.ts';
import { systemAnswers, systemTakes } from './system-takes.ts';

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
    ears: earsOf(Object.values(manifest.features)),
    lifecycle: {
      ...(definition.onInit && { onInit: definition.onInit }),
      ...(definition.onShutdown && { onShutdown: definition.onShutdown }),
    },
    migrations: { pack: migrations('pack'), app: migrations('app') },
    steps: features.flatMap(({ feature, declared, inBoth }) =>
      inBoth('steps', declared.steps, feature.steps).map(([type, { node, build, runtime, trigger, dsl }]): StepDefinition => ({
        type,
        kind: trigger ? 'trigger' : 'step',
        node,
        ...(build && { build }),
        ...(runtime && { runtime }),
        ...(trigger && { trigger }),
        ...(dsl && { dsl }),
      })),
    ),
    artifacts: features.flatMap(({ feature, declared, inBoth }) =>
      inBoth('artifacts', declared.artifacts, feature.artifacts).map(([type]) => ({ type })),
    ),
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
    ...(manifest.settings && {
      settings: Object.fromEntries(Object.entries(manifest.settings).map(([group, settings]) => [group, settingsOf(settings)])),
    }),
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
    ...(system && {
      system: {
        machine: system,
        receives: systemTakes(system),
        asks: Object.fromEntries(systemAnswers(system).map((name) => [name, []])),
      },
    }),
    // Each command as its author wrote it: whether it is `async` says how it writes
    ...(commands.length > 0 && { commands: Object.fromEntries(commands.map(([name, run]) => [name, { run }])) }),
    ...(declared.surface && { surface: { receives: [] } }),
    services: declared.services ?? [],
    ...(declared.settings && { settings: settingsOf(declared.settings) }),
    ...(views.length > 0 && { views: Object.fromEntries(views) }),
    ...(projections.length > 0 && { projections: Object.fromEntries(projections) }),
    ...(declared.flowEvents && { flowEvents: declared.flowEvents }),
  };
}

/** What a backend needs of settings: what they hold and start as. How the page looks is the window's to read */
const settingsOf = ({ title, schema, defaults }: SettingsManifest): SettingsDefinition => ({
  ...(title !== undefined && { title }),
  schema,
  defaults,
});

const migrationsOf = (migrations: Array<[string, Migration]>): PackMigration[] =>
  migrations.map(([target, { description, up }]) => ({ target, description, up }));

/** Everything a pack's features store, as one */
function earsOf(features: readonly FeatureManifest[]): PackEARS {
  const entities = features.flatMap((feature) => Object.entries(feature.entities ?? {}));
  const relations = features.flatMap((feature) => Object.entries(feature.relations ?? {}));
  const named = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, name]));
  return {
    entities: named(entities.map(([type]) => type)),
    relKinds: named(relations.map(([kind]) => kind)),
    roles: named(features.flatMap((feature) => feature.roles ?? [])),
    rowRules: Object.fromEntries(entities.map(([type, { defaults: _defaults, ...rules }]) => [type, rules])),
    relationRules: Object.fromEntries(relations),
    ranks: Object.assign({}, ...features.map((feature) => feature.ranks ?? {})),
    defaults: Object.fromEntries(entities.flatMap(([type, { defaults }]) => (defaults ? [[type, defaults]] : []))),
  };
}
