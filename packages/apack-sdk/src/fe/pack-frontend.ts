// A pack's frontend, as its build writes it and as the app registers it. The bundle holds only modules, each where the
// definition names it (`frontendModulesOf`); everything said about them is in the pack's manifest.
import type { Component } from 'vue';
import type { AnyState } from '@apackdev/state';
import { resolveName } from '../ids/refs.ts';
import type { FeatureManifest, PackManifest, ReferencesManifest, StepManifest, SurfaceManifest } from '../framework/pack-manifest.ts';
import type { StepDefinition, StepLayoutDescriptor } from '../steps/types.ts';
import type { SurfaceChrome } from './chrome.ts';
import type { PackFEFeature, PackFERegistration } from './pack-fe-registration.ts';
import { pageSurface } from './page-surface.ts';
import type { ReferenceBindings } from './reference-types.ts';
import type { Surface, SurfaceDefinition } from './surface.ts';
import type { TextEditorExtensions } from './text-editor-extensions.ts';

/** What a pack's frontend bundle exports by default */
export interface PackFrontend {
  readonly id: string;
  /** Every icon the manifest names, by its Lucide name */
  readonly icons: Readonly<Record<string, Component>>;
  readonly features?: Readonly<Record<string, FeatureModules>>;
  readonly settings?: Readonly<Record<string, SettingsModules>>;
  readonly textEditor?: Readonly<Record<string, TextEditorExtensions>>;
  readonly appExtensions?: Readonly<Record<string, Component>>;
}

interface SettingsModules {
  readonly form?: Component;
  readonly parts?: Readonly<Record<string, Component>>;
}

interface FeatureModules {
  readonly surface?: {
    readonly page?: Component;
    readonly state?: AnyState;
    readonly canvas?: Component | Readonly<Record<string, Component>>;
    readonly panel?: Component;
    readonly chat?: Component;
    readonly chrome?: SurfaceChrome<never>;
    readonly fallbackPanel?: { readonly isShown?: NonNullable<Surface['fallbackPanel']>['isShown'] };
  };
  readonly settings?: SettingsModules;
  readonly references?: {
    readonly categories?: Readonly<Record<string, { readonly useItems?: ReferenceBindings['categories'][string]['useItems'] }>>;
  };
  readonly steps?: Readonly<
    Record<
      string,
      { readonly components?: { readonly node?: Component; readonly form?: Component }; readonly layout?: StepLayoutDescriptor }
    >
  >;
  readonly artifacts?: Readonly<Record<string, Component>>;
  readonly blocks?: Readonly<Record<string, Component>>;
}

/**
 * What a pack's frontend registers with the app: what its manifest says, and the modules its bundle holds for it. Throws,
 * naming the place, when the manifest speaks of a module the bundle hasn't got.
 */
export function frontendRegistrationOf(manifest: PackManifest, frontend: PackFrontend): PackFERegistration {
  const { id } = manifest;
  if (frontend.id !== id) throw new Error(`The frontend of pack "${frontend.id}" came with the manifest of "${id}"`);
  const has: Has = (module, ...at) => {
    if (module === undefined) throw new Error(`Pack "${id}" says it has ${at.join('.')}, and its frontend doesn't. Build it again`);
    return module;
  };
  const icon = (name: string) => has(frontend.icons[name], 'icons', name);
  const features = Object.entries(manifest.features).map(([featureId, declared]) => ({
    featureId,
    declared,
    modules: frontend.features?.[featureId] ?? {},
    has: <T>(module: T | undefined, ...at: string[]) => has(module, 'features', featureId, ...at),
  }));

  return {
    id,
    features: Object.fromEntries(
      features.map(({ featureId, declared, modules, has }) => [
        featureId,
        featureRegistration(id, featureId, declared, modules, has, icon),
      ]),
    ),
    settingsForms: moduleOfEach(
      manifest.settings,
      (group, { form }) => form && has(frontend.settings?.[group]?.form, 'settings', group, 'form'),
    ),
    settingsParts: moduleOfEach(
      manifest.settings,
      (group, { layout }) => layout && partsOf(layout, frontend.settings?.[group], (part) => has(part, 'settings', group, 'parts')),
    ),
    steps: features.flatMap(({ declared, modules, has }) =>
      Object.entries(declared.steps ?? {}).map(([type, step]) =>
        stepRegistration(type, step, modules.steps?.[type], (module, ...at) => has(module, 'steps', type, ...at), icon),
      ),
    ),
    artifacts: features.flatMap(({ declared, modules, has }) =>
      Object.entries(declared.artifacts ?? {}).map(([type, artifact]) => ({
        type,
        fe: { icon: icon(artifact.icon), ...(artifact.fe && { component: has(modules.artifacts?.[type], 'artifacts', type) }) },
      })),
    ),
    blocks: features.flatMap(({ declared, modules, has }) =>
      Object.entries(declared.blocks ?? {}).map(([type, { kind, fe }]) => ({
        type,
        ...(kind && { kind }),
        ...(fe && { fe: { component: has(modules.blocks?.[type], 'blocks', type) } }),
      })),
    ),
    textEditor: moduleOfEach(manifest.textEditor, (editor, { extensions, popups, isSuggestionActive }) => {
      const modules = has(frontend.textEditor?.[editor], 'textEditor', editor);
      for (const name of extensions ?? []) has(modules.extensions?.[name], 'textEditor', editor, 'extensions', name);
      for (const name of popups ?? []) has(modules.popups?.[name], 'textEditor', editor, 'popups', name);
      if (isSuggestionActive) has(modules.isSuggestionActive, 'textEditor', editor, 'isSuggestionActive');
      return modules;
    }),
    appExtensions: Object.fromEntries(
      (manifest.appExtensions ?? []).map((place) => [place, has(frontend.appExtensions?.[place], 'appExtensions', place)]),
    ),
  };
}

/** Answers a module the manifest says there is, or throws saying where it should have been */
type Has = <T>(module: T | undefined, ...at: string[]) => T;
type Icon = (name: string) => Component;

function featureRegistration(
  packId: string,
  featureId: string,
  { designation, surface, settings, references }: FeatureManifest,
  modules: FeatureModules,
  has: Has,
  icon: Icon,
): PackFEFeature {
  return {
    ...(designation && { designation }),
    ...(surface && { surface: surfaceRegistration(resolveName(featureId, packId), surface, modules.surface ?? {}, has, icon) }),
    ...(surface?.default && { default: true }),
    ...(settings?.form && { settingsForm: has(modules.settings?.form, 'settings', 'form') }),
    ...(settings?.layout && { settingsParts: partsOf(settings.layout, modules.settings, (part) => has(part, 'settings', 'parts')) }),
    ...(references && { references: referencesRegistration(references, modules.references, has, icon) }),
  };
}

function surfaceRegistration(
  ref: ReturnType<typeof resolveName>,
  declared: SurfaceManifest,
  modules: NonNullable<FeatureModules['surface']>,
  has: Has,
  icon: Icon,
): SurfaceDefinition {
  const { label, isPinned, options, opens, hotkeys, fallbackPanel } = declared;
  const shared = { label, icon: icon(declared.icon), ...(isPinned !== undefined && { isPinned }), ...(options && { options }) };
  if (declared.page) return { ...shared, ...pageSurface({ ref, label, page: has(modules.page, 'surface', 'page'), opens }) };
  const canvas = has(modules.canvas, 'surface', 'canvas') as Component | Record<string, Component>;
  for (const route of Array.isArray(declared.canvas) ? (declared.canvas as readonly string[]) : []) {
    has((canvas as Record<string, Component>)[route], 'surface', 'canvas', route);
  }
  return {
    ...shared,
    state: has(modules.state, 'surface', 'state'),
    canvas,
    ...(declared.panel && { panel: has(modules.panel, 'surface', 'panel') }),
    ...(declared.chat && { chat: has(modules.chat, 'surface', 'chat') }),
    ...(declared.chrome && { chrome: has(modules.chrome, 'surface', 'chrome') }),
    ...(fallbackPanel && {
      fallbackPanel: { ...fallbackPanel, isShown: has(modules.fallbackPanel?.isShown, 'surface', 'fallbackPanel', 'isShown') },
    }),
    ...(hotkeys && { hotkeys: [...hotkeys] }),
  };
}

function referencesRegistration(
  { types, categories }: ReferencesManifest,
  modules: FeatureModules['references'],
  has: Has,
  icon: Icon,
): ReferenceBindings {
  return {
    types: Object.fromEntries(Object.entries(types).map(([type, drawn]) => [type, { ...drawn, icon: icon(drawn.icon) }])),
    categories: Object.fromEntries(
      Object.entries(categories).map(([id, { label, icon: name }]) => [
        id,
        { label, icon: icon(name), useItems: has(modules?.categories?.[id]?.useItems, 'references', 'categories', id, 'useItems') },
      ]),
    ),
  };
}

function stepRegistration(
  type: string,
  { node, trigger, fe }: StepManifest,
  modules: NonNullable<FeatureModules['steps']>[string] | undefined,
  has: Has,
  icon: Icon,
): StepDefinition {
  const { nodeConfig, components, layout, ...drawn } = fe;
  return {
    type,
    kind: trigger ? 'trigger' : 'step',
    node,
    fe: {
      ...drawn,
      nodeConfig: { ...nodeConfig, icon: icon(nodeConfig.icon) },
      ...(components && {
        components: {
          ...(components.node && { node: has(modules?.components?.node, 'components', 'node') }),
          ...(components.form && { form: has(modules?.components?.form, 'components', 'form') }),
        },
      }),
      ...(layout && { layout: has(modules?.layout, 'layout') }),
    },
  };
}

type Layout = NonNullable<NonNullable<FeatureManifest['settings']>['layout']>;

/** The components a settings page has parts from, by the path each is named by */
function partsOf(layout: Layout, modules: SettingsModules | undefined, has: (part: Component | undefined) => Component) {
  const paths = layout.flatMap((part) => ('component' in part ? [part.component] : []));
  return Object.fromEntries(paths.map((path) => [path, has(modules?.parts?.[path])]));
}

/** What there is a module of, by name */
function moduleOfEach<T, M>(
  declared: Readonly<Record<string, T>> | undefined,
  module: (name: string, value: T) => M | undefined,
): Record<string, M> {
  const found = Object.entries(declared ?? {}).map(([name, value]) => [name, module(name, value)] as const);
  return Object.fromEntries(found.filter((entry): entry is [string, M] => entry[1] !== undefined));
}
