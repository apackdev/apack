// A pack's manifest in the words of a hand-written `apack.json`, with the definition's own beside it as `definition`. The
// app and the tools still read what is drawn and listed of a pack from the former, so a pack written as `pack.ts` says it
// both ways until they read the latter. Where a hand-written manifest names code by `path#export`, this says `CODE`: the
// app takes the code of such a pack from its bundle.
import type { FilePath, Pack } from '@apackdev/sdk/define';
import {
  SPECIALTY_CONTENT_KEYS,
  systemAnswers,
  systemTakes,
  type BuiltPackManifest,
  type FrontendModule,
  type PackEventContracts,
  type PackFeatureEntry,
  type PackManifest,
  type SettingsDefinition,
  type SettingsManifest,
  type StepEntry,
} from '@apackdev/sdk/framework';
import { PACK_FILE } from '@apackdev/pack-format';
import { moduleFile, packPath } from './paths.ts';

const CODE = `${PACK_FILE}#default`;

export interface OldManifest {
  readonly manifest: PackManifest;
  readonly entityDestinations: Record<string, string>;
  readonly eventContracts: PackEventContracts;
}

type FeatureManifest = BuiltPackManifest['features'][string];
type StepManifest = NonNullable<FeatureManifest['steps']>[string];
/** The path of the frontend module that a definition names at a place */
type PathAt = (...at: string[]) => string;

export function oldManifest(root: string, pack: Pack, definition: BuiltPackManifest, modules: readonly FrontendModule[]): OldManifest {
  const paths = new Map(modules.map((module) => [module.at.join('.'), module.file ? moduleFile(root, module) : module.path]));
  const pathAt: PathAt = (...at) => paths.get(at.join('.'))!;
  const fromPack = (path: FilePath) => packPath(root, pack, path);
  const { id, name, version, description, license, hostVersion, content, contentWriters, migrations, settings, dsl, textEditor } =
    definition;
  const { build, checks, help, dsl: languages = {}, content: sources = {} } = pack.definition;
  const features = Object.entries(definition.features);
  const gathered = <T>(part: (feature: FeatureManifest) => Readonly<Record<string, T>> | undefined): Record<string, T> =>
    Object.assign({}, ...features.map(([, feature]) => part(feature) ?? {}));
  const steps = features.flatMap(([featureId, feature]) =>
    Object.entries(feature.steps ?? {}).map(([type, step]): [string, StepEntry] => [
      type,
      oldStep(step, (...at) => pathAt('features', featureId, 'steps', type, ...at)),
    ]),
  );

  const manifest: PackManifest = {
    id,
    name,
    version,
    description,
    license,
    hostVersion,
    data: {
      relations: gathered((feature) => feature.relations),
      roles: features.flatMap(([, feature]) => feature.roles ?? []),
      ranks: gathered((feature) => feature.ranks),
    },
    features: Object.fromEntries(
      features.map(([featureId, feature]) => [featureId, oldFeature(feature, (...at) => pathAt('features', featureId, ...at))]),
    ),
    extensions: {
      settings: each(settings, (group, groupId) => oldSettings(group, (...at) => pathAt('settings', groupId, ...at))),
      help: help && { path: fromPack(help) },
      steps: Object.fromEntries(steps),
      artifacts: Object.fromEntries(
        features.flatMap(([featureId, { artifacts = {} }]) =>
          Object.entries(artifacts).map(([type, { icon, fe }]) => [
            type,
            { icon, fe: fe && pathAt('features', featureId, 'artifacts', type) },
          ]),
        ),
      ),
      blocks: Object.fromEntries(
        features.flatMap(([featureId, { blocks = {} }]) =>
          Object.entries(blocks).map(([type, { kind, fe, generateAsideText }]) => [
            type,
            { kind, fe: fe && pathAt('features', featureId, 'blocks', type), be: generateAsideText && CODE },
          ]),
        ),
      ),
      dsl: each(dsl, ({ targets, globals, prefix }, language) => ({
        entry: fromPack(languages[language].entry),
        inline: languages[language].inline as string[] | undefined,
        targets: [...targets],
        globals,
        prefix,
      })),
      textEditor: each(textEditor, ({ extensions, popups, isSuggestionActive }, editor) => ({
        extensions: byName(extensions, (part) => `${pathAt('textEditor', editor, 'extensions', part)}#default`),
        popups: byName(popups, (part) => pathAt('textEditor', editor, 'popups', part)),
        isSuggestionActive: isSuggestionActive && `${pathAt('textEditor', editor, 'isSuggestionActive')}#default`,
      })),
      appExtensions: byName(definition.appExtensions, (place) => pathAt('appExtensions', place)),
    },
    lifecycle: { onInit: pack.definition.onInit && CODE, onShutdown: pack.definition.onShutdown && CODE },
    content: content && {
      sources: each(content, ({ onUserEdit }, key) => {
        const source = sources[key];
        const path = fromPack(typeof source === 'string' ? source : source.path);
        return { path, onUserEdit, ...(!SPECIALTY_CONTENT_KEYS.includes(key) && { format: key }) };
      }),
      formats: Object.fromEntries(
        Object.entries(content)
          .filter(([key]) => !SPECIALTY_CONTENT_KEYS.includes(key))
          .map(([key, { entities, identity }]) => [
            key,
            { compiler: PACK_FILE, entity: entities as string[], identity: identity as string[] },
          ]),
      ),
      writers: byName(contentWriters, () => CODE),
    },
    migrations: migrations && {
      app: each(migrations.app, (description) => ({ description, up: CODE })),
      pack: each(migrations.pack, (description) => ({ description, up: CODE })),
    },
    build: build && {
      opaqueDeps: build.opaqueDeps as string[] | undefined,
      bundleUi: build.bundleUi,
      workers: each(build.workers, fromPack),
    },
    checks,
    definition,
  };
  return {
    manifest: said(manifest),
    entityDestinations: Object.fromEntries(
      features.flatMap(([featureId, { surface }]) => (surface?.opens ?? []).map((type) => [type, featureId])),
    ),
    eventContracts: eventContractsOf(pack),
  };
}

function oldFeature(feature: FeatureManifest, pathAt: PathAt): PackFeatureEntry {
  const { description, designation, entities, settings, system, surface, services, views, commands, projections, references } = feature;
  return {
    description,
    designation,
    entities: each(entities, ({ shortCode, indexes, search, embed, substrings, changeOrder }) => ({
      shortCode,
      indexes,
      search,
      embed,
      substrings,
      changeOrder,
    })) as PackFeatureEntry['entities'],
    settings: settings && oldSettings(settings, (...at) => pathAt('settings', ...at)),
    system: system && { entry: PACK_FILE },
    surface: surface && oldSurface(surface, (...at) => pathAt('surface', ...at)),
    services: byName(services, () => CODE),
    views: views && CODE,
    commands: commands && CODE,
    projections: projections && CODE,
    references: references && {
      types: references.types as NonNullable<PackFeatureEntry['references']>['types'],
      categories: Object.fromEntries(
        Object.entries(references.categories).map(([id, category]) => [
          id,
          { ...category, useItems: `${pathAt('references', 'categories', id, 'useItems')}#default` },
        ]),
      ),
    },
  };
}

const oldSettings = ({ schema, defaults, title, layout, form }: SettingsManifest, pathAt: PathAt): SettingsDefinition => ({
  schema,
  defaults: { ...defaults },
  title,
  layout,
  form: form && pathAt('form'),
});

function oldSurface(surface: NonNullable<FeatureManifest['surface']>, pathAt: PathAt): NonNullable<PackFeatureEntry['surface']> {
  const {
    label,
    icon,
    default: opensFirst,
    defaultVisible,
    isPinned,
    options,
    hotkeys,
    page,
    canvas,
    panel,
    chat,
    chrome,
    fallbackPanel,
  } = surface;
  const shared = { label, icon, default: opensFirst, defaultVisible, isPinned, options, hotkeys };
  if (page) return { ...shared, state: pathAt('page'), canvas: pathAt('page') };
  return {
    ...shared,
    state: pathAt('state'),
    canvas:
      canvas === true ? pathAt('canvas') : { routes: Object.fromEntries((canvas ?? []).map((route) => [route, pathAt('canvas', route)])) },
    panel: panel && pathAt('panel'),
    chat: chat && pathAt('chat'),
    chrome: chrome && pathAt('chrome'),
    fallbackPanel: fallbackPanel && { ...fallbackPanel, isShown: `${pathAt('fallbackPanel', 'isShown')}#default` },
  };
}

function oldStep({ node, build, runtime, trigger, dsl, fe }: StepManifest, pathAt: PathAt): StepEntry {
  const { components, layout: _layout, ...drawn } = fe;
  return {
    kind: trigger ? 'trigger' : 'step',
    node: node as StepEntry['node'],
    build: withCode(build, ['compile', 'validate', 'getLabel', 'decompile', 'branches']) as StepEntry['build'],
    trigger: withCode(trigger, ['compile', 'decompile', 'validateTrack', 'validate', 'register']) as StepEntry['trigger'],
    runtime: withCode(runtime, ['handler']) as StepEntry['runtime'],
    dsl: dsl as StepEntry['dsl'],
    fe: {
      ...drawn,
      components: components && {
        node: components.node && pathAt('components', 'node'),
        form: components.form && pathAt('components', 'form'),
      },
    },
  };
}

/** A part with its code named, where the definition's manifest says `true` for it */
const withCode = (part: object | undefined, code: readonly string[]) =>
  part && Object.fromEntries(Object.entries(part).map(([key, value]) => [key, code.includes(key) ? CODE : (value as unknown)]));

/** What each system takes and answers. A surface takes whatever it is sent: its machine is what knows */
const eventContractsOf = ({ definition }: Pack): PackEventContracts =>
  Object.fromEntries(
    Object.entries(definition.features)
      .filter(([, { definition: feature }]) => feature.system || feature.surface)
      .map(([id, { definition: feature }]) => [
        id,
        {
          ...(feature.system && {
            system: {
              incoming: systemTakes(feature.system),
              outgoing: [],
              asks: Object.fromEntries(systemAnswers(feature.system).map((name) => [name, []])),
            },
          }),
          ...(feature.surface && { surface: { receives: ['*'] } }),
        },
      ]),
  );

function each<T, R>(record: Readonly<Record<string, T>> | undefined, map: (value: T, name: string) => R): Record<string, R> | undefined {
  return record && Object.fromEntries(Object.entries(record).map(([name, value]) => [name, map(value, name)]));
}

const byName = (names: readonly string[] | undefined, map: (name: string) => string): Record<string, string> | undefined =>
  names && Object.fromEntries(names.map((name) => [name, map(name)]));

/** Without what wasn't said, and without the sections that would be empty */
function said(manifest: PackManifest): PackManifest {
  const plain = JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>;
  const { definition, features, ...sections } = plain;
  for (const [name, section] of Object.entries(sections)) {
    if (typeof section !== 'object' || section === null) continue;
    for (const [part, value] of Object.entries(section)) if (isEmpty(value)) delete (section as Record<string, unknown>)[part];
    if (isEmpty(section)) delete plain[name];
  }
  return {
    ...(plain as unknown as PackManifest),
    features: features as PackManifest['features'],
    definition: definition as BuiltPackManifest,
  };
}

const isEmpty = (value: unknown): boolean => typeof value === 'object' && value !== null && Object.keys(value).length === 0;
