// A pack's definition, read as data. A build writes what `describePack` answers as the pack's manifest, and imports what
// `frontendModulesOf` lists into its frontend bundle.
import type { RowRules } from '@elmdb/ears';
import { defaultsOf, objectSchema } from '../define/fields.ts';
import type { Entity } from '../define/entity.ts';
import type { AnyFeature, Artifact, Block, References, SettingsPart } from '../define/feature.ts';
import type { FlowStep } from '../define/flow.ts';
import type { ContentSource, Pack, SettingsGroup } from '../define/pack.ts';
import { SCRIPT_NAMES, scriptText } from '../define/script-text.ts';
import { outputSchema, paramsSchema, type ParamSchema, type ScriptDefinition } from '../define/script.ts';
import type { StepDefinition } from '../define/step.ts';
import type { FilePath } from '../define/source.ts';
import { inWords } from '../utils/shared.ts';
import { _manifestProblems } from './manifest-problems.ts';
import { systemAnswers } from './system-takes.ts';
import type {
  ContentManifest,
  EntityManifest,
  FeatureManifest,
  PackManifest,
  ReferencesManifest,
  ScriptManifest,
  StepManifest,
  SurfaceManifest,
} from './pack-manifest.ts';
import type { SettingsDefinition } from './settings-definition.ts';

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
  const problems = [
    ...known,
    ...textlessScripts(pack),
    ..._manifestProblems(manifest),
    ...asksOfTwo(pack),
    ...projectionsOutOfStep(pack),
    ...unknownToFlows(pack),
  ];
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

/** The projections made from what the pack doesn't store, or whose changes the database doesn't keep in order: they are kept in step by those */
function projectionsOutOfStep({ definition }: Pack): string[] {
  const features = Object.entries(definition.features);
  const own = features.flatMap(([, { definition: feature }]) => Object.entries(feature.entities ?? {}));
  const rules = new Map<string, RowRules>(own.map(([type, entity]) => [type, entity.rules] as const));
  return features.flatMap(([id, { definition: feature }]) =>
    Object.entries(feature.projections ?? {}).flatMap(([name, { from }]) =>
      from
        .filter((type) => !rules.get(type)?.changeOrder)
        .map((type) => {
          const why = rules.has(type)
            ? "whose changes aren't kept in order: give it `changeOrder: true`"
            : "an entity the pack doesn't store";
          return `features.${id}.projections.${name} is made from ${type}, ${why}`;
        }),
    ),
  );
}

/**
 * What a flow of the pack's names that the pack doesn't have. A build knows no other pack: what it names of one the app
 * looks for, and says on the flow's page
 */
function unknownToFlows({ definition: { id, features, scripts = [], flows = [] } }: Pack): string[] {
  const named = (names: readonly string[]) => names.map((name) => `${id}/${name}`);
  const scriptsOf = (kind: ScriptDefinition['kind']) => named(scripts.filter((script) => script.kind === kind).map((script) => script.id));
  const own: Record<InFlow, string[]> = {
    'action': scriptsOf('action'),
    'prompt': scriptsOf('prompt'),
    'flow': named(flows.map((flow) => flow.id)),
    'kind of step': named(Object.values(features).flatMap(({ definition: { steps = {} } }) => Object.keys(steps))),
  };
  return flows.flatMap(({ id: flow, triggers }) =>
    [...namesIn(triggers.flatMap(({ steps }) => steps))]
      .filter(({ what, name }) => (!name.includes('/') || name.startsWith(`${id}/`)) && !own[what].includes(name))
      .map(
        ({ what, name, step }) =>
          `The flow "${flow}" names the ${what} "${name}" in its step "${step}", and the pack has ${own[what].join(', ') || 'none'}`,
      ),
  );
}

type InFlow = 'action' | 'prompt' | 'flow' | 'kind of step';

/** What steps name, those in their branches too, each with the step that does */
function* namesIn(steps: readonly FlowStep[]): Generator<{ what: InFlow; name: string; step: string }> {
  for (const step of steps) {
    if (step.type === 'branch') yield* namesIn([...step.branches.flatMap((branch) => branch.steps), ...(step.else ?? [])]);
    else {
      const [what, name] = nameIn(step);
      if (name !== undefined) yield { what, name, step: step.id };
    }
  }
}

function nameIn(step: Exclude<FlowStep, { type: 'branch' }>): [what: InFlow, name: string | undefined] {
  switch (step.type) {
    case 'action':
      return ['action', step.action];
    case 'model':
      return ['prompt', step.prompt];
    case 'run-flow':
      return ['flow', step.flow];
    default:
      return ['kind of step', step.type];
  }
}

/** Every frontend module a pack names, each with where it names it */
export function frontendModulesOf(pack: Pack): FrontendModule[] {
  const modules: FrontendModule[] = [];
  describe(pack, { version: '0.0.0' }, (module) => modules.push(module));
  return modules;
}

/** The icons a manifest names, by their Lucide names. The pack's frontend holds each (`PackFrontend.icons`) */
export function iconsOf({ features }: PackManifest): string[] {
  const icons = Object.values(features).flatMap(({ surface, settings, references, steps, artifacts }) => [
    ...(surface ? [surface] : []),
    ...(settings ? [settings] : []),
    ...Object.values(references?.types ?? {}),
    ...Object.values(references?.categories ?? {}),
    ...Object.values(steps ?? {}),
    ...Object.values(artifacts ?? {}),
  ]);
  return [...new Set(icons.flatMap(({ icon }) => icon ?? []))].sort();
}

/** Whether a window has something to load of a pack: an icon, or a module that its manifest speaks of */
export const hasFrontend = (manifest: PackManifest): boolean =>
  iconsOf(manifest).length > 0
  || Object.values(manifest.features).some(
    ({ blocks = {}, settings }) => Object.values(blocks).some(({ fe }) => fe) || hasComponents(settings),
  )
  || Object.values(manifest.settings ?? {}).some(hasComponents)
  || Object.keys(manifest.textEditor ?? {}).length > 0
  || !!manifest.appExtensions?.length;

const hasComponents = (settings: SettingsDefinition | undefined): boolean =>
  !!settings?.form || !!settings?.layout?.some((part) => 'component' in part);

type Found = (module: FrontendModule) => void;

/** Takes the module named at one place: a component a window loads when it draws it, or with `atStart` one it starts with */
type Take = (path: FilePath, at: string[], atStart?: 'atStart') => true;

function describe({ definition, file }: Pack, { version, license }: PackPackage, found: Found): PackManifest {
  const { id, name, description, hostVersion, features, settings, scripts, flows, content, migrations } = definition;
  const { documents, help, dsl, textEditor } = definition;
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
    migrations: migrations && {
      pack: each(migrations.pack, (migration) => migration.description),
      app: each(migrations.app, (migration) => migration.description),
    },
    documents: documents && (true as const),
    help: help && (true as const),
    dsl: each(dsl, ({ globals }) => ({ globals })),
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
  const { description, designation, entities, relations, roles, ranks } = definition;
  const { settings, settingsLayout, settingsForm, settingsIcon } = definition;
  const take = takeFrom(file);
  return {
    description,
    designation,
    entities: each(entities, describeEntity),
    relations: each(relations, ({ weighted, ...rules }) => ({ ...rules, ...(weighted && { weighted }) })),
    roles,
    ranks,
    settings: settings && {
      ...describeSettings(
        { fields: settings, layout: settingsLayout, form: settingsForm, title: definition.surface?.label ?? inWords(featureId) },
        [...at, 'settings'],
        take,
      ),
      icon: settingsIcon,
    },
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
    steps: each(definition.steps, describeStep),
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

function describeSettings({ title, fields, layout, form }: SettingsGroup, at: string[], take: Take): SettingsDefinition {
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

  const { state, canvas, panel, chat, chrome } = surface;
  // Every surface's machine starts with the window, and the chat is drawn then
  take(state, [...at, 'state'], 'atStart');
  return {
    ...shared,
    canvas:
      typeof canvas === 'string'
        ? take(canvas, [...at, 'canvas'])
        : takeEach(canvas, (path, route) => take(path, [...at, 'canvas', route])),
    panel: panel && take(panel, [...at, 'panel']),
    chat: chat && take(chat, [...at, 'chat'], 'atStart'),
    chrome: chrome && take(chrome, [...at, 'chrome'], 'atStart'),
  };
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

const describeStep = ({ label, icon, description, params, output }: StepDefinition): StepManifest => ({
  label,
  icon,
  description,
  params: paramsSchema(params),
  output: output && outputSchema(output),
});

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

function describeContent({ format }: ContentSource): ContentManifest {
  const { entity, identity } = format;
  const files = 'format' in format && format.format === 'markdown-tree' ? format : undefined;
  const entities = typeof entity === 'string' ? [entity] : entity;
  const folders = files?.tree?.branchEntity;
  return {
    entities: folders === undefined ? entities : [...new Set([...entities, folders])],
    identity,
    relKind: files?.tree?.relKind,
    media: files?.media === undefined ? undefined : true,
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

/** A part of a definition as data: everything it holds, and `true` where it holds code */
type AsData<T> = T extends (...args: never) => unknown ? true : T extends object ? { readonly [K in keyof T]: AsData<T[K]> } : T;

/** Plain JSON: code becomes `true`, and what wasn't said is left out */
function asData<T>(value: T): AsData<T> {
  return JSON.parse(JSON.stringify(value, (_key, item: unknown) => (typeof item === 'function' ? true : item))) as AsData<T>;
}
