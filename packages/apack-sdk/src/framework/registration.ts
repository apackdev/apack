// What a pack's backend registers with the app: the facts its manifest states, and the code its definition holds for them.
import type { AnyState } from '@apackdev/state';
import type { AnyFeature } from '../define/feature.ts';
import type { Migration, Pack } from '../define/pack.ts';
import type { StepDefinition } from '../steps/types.ts';
import { SYSTEM_EVENT_TYPES } from './define-system.ts';
import type { FeatureManifest, PackManifest, SettingsManifest } from './pack-manifest.ts';
import type { SettingsDefinition } from './settings-definition.ts';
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
  const features = inBoth('features', manifest.features, definition.features).map(([featureId, { definition: feature }]) => ({
    featureId,
    feature,
    declared: manifest.features[featureId]!,
    inBoth: <T>(part: string, declared: Names, code: Readonly<Record<string, T>> | undefined) =>
      inBoth(`features.${featureId}.${part}`, declared, code),
  }));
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
    scripts: inBoth('scripts', idsOf(manifest.scripts), byId(definition.scripts)).map(([, script]) => script),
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
const byId = <T extends { id: string }>(items: readonly T[] = []) => Object.fromEntries(items.map((item) => [item.id, item]));

function featureRegistration(feature: AnyFeature['definition'], declared: FeatureManifest, inBoth: InBoth): PackFeature {
  const views = inBoth('views', declared.views, feature.views);
  const commands = inBoth('commands', declared.commands, feature.commands);
  const projections = inBoth('projections', declared.projections, feature.projections);
  const { system } = feature;
  return {
    ...(declared.designation && { designation: declared.designation }),
    ...(system && { system: { machine: system, receives: systemTakes(system) } }),
    // Each command as its author wrote it: whether it is `async` says how it writes
    ...(commands.length > 0 && { commands: Object.fromEntries(commands.map(([name, run]) => [name, { run }])) }),
    ...(declared.surface && { surface: { receives: [] } }),
    services: declared.services ?? [],
    ...(declared.settings && { settings: settingsOf(declared.settings) }),
    ...(views.length > 0 && { views: Object.fromEntries(views) }),
    ...(projections.length > 0 && { projections: Object.fromEntries(projections) }),
  };
}

/** What a backend needs of settings: what they hold and start as. How the page looks is the window's to read */
const settingsOf = ({ title, schema, defaults }: SettingsManifest): SettingsDefinition => ({
  ...(title !== undefined && { title }),
  schema,
  defaults,
});

/** The part of a machine's definition that says what it takes. Every state in it has the same keys */
interface TakingState {
  readonly on?: object;
  readonly answers?: object;
  readonly states?: Readonly<Record<string, TakingState>>;
}

/** The events and asks a system takes from others in any of its states, and those the app sends every system */
export function systemTakes(machine: AnyState): string[] {
  const taken = new Set<string>(SYSTEM_EVENT_TYPES);
  const read = ({ on = {}, answers = {}, states = {} }: TakingState): void => {
    for (const name of [...Object.keys(on), ...Object.keys(answers)]) taken.add(name);
    for (const state of Object.values(states)) read(state);
  };
  read(machine.def as TakingState);
  return [...taken];
}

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
