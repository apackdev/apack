// A pack's definition, read as data. A build writes what `describePack` answers as the pack's manifest, and imports what
// `frontendModulesOf` lists into its frontend bundle.
import type { RowRules } from '@elmdb/ears';
import { defaultsOf, objectSchema, type Fields } from '../define/fields.ts';
import type { Entity } from '../define/entity.ts';
import type { AnyFeature, Artifact, Block, MachineSurface, References, SettingsPart, Step } from '../define/feature.ts';
import type { ContentSource, Pack, SettingsGroup } from '../define/pack.ts';
import { SCRIPT_NAMES, scriptText } from '../define/script-text.ts';
import { outputSchema, paramsSchema, type ParamSchema, type ScriptDefinition } from '../define/script.ts';
import type { FilePath } from '../define/source.ts';
import { SDK_ROW_RULES } from '../types/sdk-entities.ts';
import { inWords } from '../utils/shared.ts';
import { manifestProblems } from './manifest-problems.ts';
import { systemAnswers } from './system-takes.ts';
import type {
  AsData,
  ContentManifest,
  EntityManifest,
  FeatureManifest,
  PackManifest,
  ReferencesManifest,
  ScriptManifest,
  SettingsManifest,
  StepManifest,
  SurfaceManifest,
} from './pack-manifest.ts';

/** A frontend module a definition names */
export interface FrontendModule {
  /** Where the definition names it, key by key: `features`, `prompts`, `surface`, `page` */
  readonly at: readonly string[];
  readonly path: FilePath;
  /** The file it is named in, which the path is from, when a build is reading the definition */
  readonly file?: string;
  /** A window loads it when it first draws it. The rest it loads as it starts: the code it calls, and what is drawn by then */
  readonly onDemand: boolean;
}

/** What a pack's `package.json` says of it, that its definition doesn't */
export interface PackPackage {
  readonly version: string;
  readonly license?: string;
}

/** What has to change in a pack before it can be described, each a sentence that says where */
export class PackDefinitionError extends Error {
  readonly problems: readonly string[];
  constructor(packId: string, problems: readonly string[]) {
    super(`Pack "${packId}" is not right yet:\n${problems.map((line) => `  ${line}`).join('\n')}`);
    this.name = 'PackDefinitionError';
    this.problems = problems;
  }
}

/**
 * The manifest of a pack: what it has, as plain data. Throws a `PackDefinitionError` for one that contradicts itself, with
 * the problems the caller knows of already
 */
export function describePack(pack: Pack, from: PackPackage, known: readonly string[] = []): PackManifest {
  const manifest = describe(pack, from, () => {});
  const problems = [...known, ...textlessScripts(pack), ...manifestProblems(manifest), ...asksOfTwo(pack), ...orderlessProjections(pack)];
  if (problems.length > 0) throw new PackDefinitionError(manifest.id, problems);
  return manifest;
}

/** The scripts whose text can't be taken from them, and that is what the app runs */
const textlessScripts = ({ definition: { scripts = [] } }: Pack): string[] =>
  scripts
    .filter(({ run }) => scriptText(run) === undefined)
    .map(
      ({ id }) =>
        `The script "${id}" has to be written as \`run({ params, services }) { … }\`, with any of ${SCRIPT_NAMES.join(', ')} in its brackets`,
    );

/** What a feature's command and its system would both answer. The command would, and the system never hear of it */
const asksOfTwo = ({ definition }: Pack): string[] =>
  Object.entries(definition.features).flatMap(([id, { definition: feature }]) => {
    const { commands = {}, search, system } = feature;
    return (system ? systemAnswers(system) : []).flatMap((name) => {
      const other = Object.hasOwn(commands, name) ? 'commands' : search && name === 'search' ? 'search' : undefined;
      return other ? [`The ask "${name}" of ${id} is answered twice: features.${id}.${other}, features.${id}.system`] : [];
    });
  });

/** The projections made from an entity whose changes the database doesn't keep in order, which is what they are kept in step by */
function orderlessProjections({ definition }: Pack): string[] {
  const features = Object.entries(definition.features);
  const own = features.flatMap(([, { definition: feature }]) => Object.entries(feature.entities ?? {}));
  const rules = new Map<string, RowRules>([
    ...Object.entries(SDK_ROW_RULES),
    ...own.map(([type, entity]) => [type, entity.rules] as const),
  ]);
  return features.flatMap(([id, { definition: feature }]) =>
    Object.entries(feature.projections ?? {}).flatMap(([name, { from }]) =>
      from
        .filter((type) => !rules.get(type)?.changeOrder)
        .map(
          (type) =>
            `features.${id}.projections.${name} is made from ${type}, whose changes aren't kept in order: give it \`changeOrder: true\``,
        ),
    ),
  );
}

/** Every frontend module a pack names, each with where it names it */
export function frontendModulesOf(pack: Pack): FrontendModule[] {
  const modules: FrontendModule[] = [];
  describe(pack, { version: '0.0.0' }, (module) => modules.push(module));
  return modules;
}

/** The icons a manifest names, by their Lucide names. The pack's frontend holds each (`PackFrontend.icons`) */
export function iconsOf({ features }: PackManifest): string[] {
  const icons = Object.values(features).flatMap(({ surface, references, steps, artifacts }) => [
    ...(surface ? [surface] : []),
    ...Object.values(references?.types ?? {}),
    ...Object.values(references?.categories ?? {}),
    ...Object.values(steps ?? {}).map(({ fe }) => fe.nodeConfig),
    ...Object.values(artifacts ?? {}),
  ]);
  return [...new Set(icons.map(({ icon }) => icon))].sort();
}

type Found = (module: FrontendModule) => void;

/** Takes the module named at one place: a component a window loads when it draws it, or with `atStart` one it starts with */
type Take = (path: FilePath, at: string[], atStart?: 'atStart') => true;

function describe({ definition, file }: Pack, { version, license }: PackPackage, found: Found): PackManifest {
  const { id, name, description, hostVersion, features, settings, scripts, flows, content, contentWriters, migrations } = definition;
  const { help, dsl, textEditor } = definition;
  const takeFrom =
    (from: string | undefined): Take =>
    (path, at, atStart) => {
      found({ at, path, ...(from !== undefined && { file: from }), onDemand: atStart === undefined });
      return true;
    };
  const take = takeFrom(file);
  return asData({
    id,
    name,
    version,
    description,
    license,
    hostVersion,
    features: each(features, (feature, featureId) => describeFeature(feature, featureId, takeFrom)),
    settings: each(settings, (group, groupId) => describeSettings(group, ['settings', groupId], take)),
    scripts: scripts?.map(describeScript),
    flows: flows?.map(({ id, label, description }) => ({ id, label, description })),
    content: each(content, describeContent),
    contentWriters: namesOf(contentWriters),
    migrations: migrations && {
      pack: each(migrations.pack, (migration) => migration.description),
      app: each(migrations.app, (migration) => migration.description),
    },
    help: help && (true as const),
    dsl: each(dsl, ({ entry: _entry, inline: _inline, ...language }) => language),
    textEditor: each(textEditor, ({ extensions, popups, isSuggestionActive }, editor) => ({
      extensions: takeEach(extensions, (path, part) => take(path, ['textEditor', editor, 'extensions', part], 'atStart')),
      // It listens for what is typed from the moment the editor is there
      popups: takeEach(popups, (path, part) => take(path, ['textEditor', editor, 'popups', part], 'atStart')),
      isSuggestionActive: isSuggestionActive && take(isSuggestionActive, ['textEditor', editor, 'isSuggestionActive'], 'atStart'),
    })),
    appExtensions: takeEach(definition.appExtensions, (path, place) => take(path, ['appExtensions', place])),
  } satisfies PackManifest);
}

function describeFeature(
  { definition, file }: AnyFeature,
  featureId: string,
  takeFrom: (file: string | undefined) => Take,
): FeatureManifest {
  const at = ['features', featureId];
  const { description, designation, entities, relations, roles, ranks, settings, settingsLayout, settingsForm } = definition;
  const take = takeFrom(file);
  return {
    description,
    designation,
    entities: each(entities, describeEntity),
    relations: each(relations, ({ weighted, ...rules }) => ({ ...rules, ...(weighted && { weighted }) })),
    roles,
    ranks,
    settings:
      settings
      && describeSettings(
        // A surface's label is what its settings go by
        { fields: settings, layout: settingsLayout, form: settingsForm, title: definition.surface ? undefined : inWords(featureId) },
        [...at, 'settings'],
        take,
      ),
    views: namesOf(definition.views),
    commands: namesOf(definition.commands),
    system: definition.system && true,
    search: definition.search && true,
    attention: definition.attention && true,
    surface: definition.surface && describeSurface(definition.surface, [...at, 'surface'], take),
    services: namesOf(definition.services),
    projections: namesOf(definition.projections),
    flowEvents: each(definition.flowEvents, ({ schema }) => schema as ParamSchema),
    references: definition.references && describeReferences(definition.references, [...at, 'references'], take),
    steps: each(definition.steps, (step, type) => describeStep(step, [...at, 'steps', type], takeFrom(step.file ?? file))),
    artifacts: each(definition.artifacts, ({ icon, fe, file: from }: Artifact, type) => ({
      icon,
      fe: fe && takeFrom(from ?? file)(fe, [...at, 'artifacts', type]),
    })),
    blocks: each(definition.blocks, ({ fe, file: from, kind, generateAsideText }: Block, type) => ({
      kind,
      generateAsideText: generateAsideText && true,
      // A block that arrived after its message would move the conversation
      fe: fe && takeFrom(from ?? file)(fe, [...at, 'blocks', type], 'atStart'),
    })),
  };
}

function describeEntity({ fields, rules }: Entity): EntityManifest {
  const defaults = defaultsOf(fields);
  return { ...rules, ...(Object.keys(defaults).length > 0 && { defaults }) };
}

function describeSettings(
  { title, fields, layout, form }: Partial<SettingsGroup> & { fields: Fields },
  at: string[],
  take: Take,
): SettingsManifest {
  for (const part of layout ?? []) takePart(part, at, take);
  return { schema: objectSchema(fields), defaults: defaultsOf(fields), title, layout, form: form && take(form, [...at, 'form']) };
}

function takePart(part: SettingsPart, at: string[], take: Take): void {
  if ('component' in part) take(part.component, [...at, 'parts', part.component]);
}

function describeSurface(surface: NonNullable<AnyFeature['definition']['surface']>, at: string[], take: Take): SurfaceManifest {
  const { label, icon, default: opensFirst, defaultVisible, isPinned, palette, options, opens } = surface;
  const shared = { label, icon, default: opensFirst, defaultVisible, isPinned, palette, options, opens };
  if (surface.page) return { ...shared, page: take(surface.page, [...at, 'page']) };

  const { state, canvas, panel, chat, chrome, fallbackPanel, hotkeys } = surface;
  // Every surface's machine starts with the window, and the chat is drawn then
  take(state, [...at, 'state'], 'atStart');
  return {
    ...shared,
    hotkeys,
    canvas:
      typeof canvas === 'string'
        ? take(canvas, [...at, 'canvas'])
        : takeEach(canvas, (path, route) => take(path, [...at, 'canvas', route])),
    panel: panel && take(panel, [...at, 'panel']),
    chat: chat && take(chat, [...at, 'chat'], 'atStart'),
    chrome: chrome && take(chrome, [...at, 'chrome'], 'atStart'),
    fallbackPanel: fallbackPanel && describeFallback(fallbackPanel, at, take),
  };
}

function describeFallback({ isShown, ...panel }: NonNullable<MachineSurface['fallbackPanel']>, at: string[], take: Take) {
  take(isShown, [...at, 'fallbackPanel', 'isShown'], 'atStart');
  return panel;
}

function describeReferences({ types, categories }: References, at: string[], take: Take): ReferencesManifest {
  return {
    types,
    categories: each(categories, ({ useItems, ...category }, id) => {
      take(useItems, [...at, 'categories', id, 'useItems'], 'atStart');
      return category;
    }),
  };
}

function describeStep({ file: _file, fe, ...step }: Step, at: string[], take: Take): StepManifest {
  const { components, layout, ...drawn } = fe;
  return {
    ...asData(step),
    fe: {
      ...drawn,
      components: components && {
        node: components.node && take(components.node, [...at, 'components', 'node']),
        form: components.form && take(components.form, [...at, 'components', 'form']),
      },
      layout: layout && take(layout, [...at, 'layout'], 'atStart'),
    },
  };
}

const describeScript = ({ id, kind, label, description, category = 'General', params, output, run }: ScriptDefinition): ScriptManifest => ({
  id,
  kind,
  label,
  description,
  category,
  params: paramsSchema(params),
  output: output && outputSchema(output),
  code: scriptText(run) ?? '',
});

function describeContent(source: FilePath | ContentSource): ContentManifest {
  if (typeof source === 'string') return {};
  const { onUserEdit, format } = source;
  if (!format) return { onUserEdit };
  const { entity, identity } = format;
  const read = 'compile' in format ? undefined : format;
  return {
    onUserEdit,
    entities: typeof entity === 'string' ? [entity] : entity,
    identity,
    relKind: read?.tree?.relKind,
    media: read?.media === undefined ? undefined : true,
  };
}

/** The names in a record, or nothing where there are none */
const namesOf = (record: Readonly<Record<string, unknown>> | undefined): string[] | undefined => {
  const names = Object.keys(record ?? {});
  return names.length > 0 ? names : undefined;
};

/** Maps a record by name; nothing where it has no names */
function each<T, R>(record: Readonly<Record<string, T>>, map: (value: T, name: string) => R): Record<string, R>;
function each<T, R>(record: Readonly<Record<string, T>> | undefined, map: (value: T, name: string) => R): Record<string, R> | undefined;
function each<T, R>(record: Readonly<Record<string, T>> | undefined, map: (value: T, name: string) => R): Record<string, R> | undefined {
  return record && Object.fromEntries(Object.entries(record).map(([name, value]) => [name, map(value, name)]));
}

/** Takes every module of a record, and answers their names */
function takeEach(
  paths: Readonly<Record<string, FilePath>> | undefined,
  take: (path: FilePath, name: string) => void,
): string[] | undefined {
  for (const [name, path] of Object.entries(paths ?? {})) take(path, name);
  return namesOf(paths);
}

/** Plain JSON: code becomes `true`, and what wasn't said is left out */
function asData<T>(value: T): AsData<T> {
  return JSON.parse(JSON.stringify(value, (_key, item: unknown) => (typeof item === 'function' ? true : item))) as AsData<T>;
}
