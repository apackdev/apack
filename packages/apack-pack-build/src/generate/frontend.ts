/**
 * `ref.ts`, `paths.ts` and `fe.ts`: the names a pack may write, and what its components reach other surfaces with.
 */
import { _mergeProvenance, packFeatures } from '@apackdev/pack-format';
import { HOST_SURFACE_EVENT_TYPES, HOST_SYSTEM_EVENT_TYPES } from '@apackdev/sdk/events';
import { HEADER, depAlias, toImportPath } from './output.ts';
import { viewEntries } from './contributions.ts';
import { type GenerationContext, publishesSurfaceState } from './context.ts';
import { contractsOf, depTypeImports } from './targets.ts';

export function generateRef(context: GenerationContext): string {
  const { manifest, depSnapshots } = context;
  const names = [
    ...new Set([
      ...packFeatures(manifest).flatMap((f) => [f.id, `${manifest.id}/${f.id}`]),
      ...[...depSnapshots].flatMap(([depId, snap]) => packFeatures(snap.manifest).map((f) => `${depId}/${f.id}`)),
      ...Object.keys(_mergeProvenance('surfaces', [...depSnapshots])),
      ...Object.keys(HOST_SURFACE_EVENT_TYPES),
      ...Object.keys(HOST_SYSTEM_EVENT_TYPES),
    ]),
  ];
  return `${HEADER}
import { resolveName, type FeatureRef } from '@apackdev/sdk/ids';

/** Own features accept local IDs or qualified refs; dependencies and host features use qualified refs. */
export type FeatureName = ${names.map((name) => `'${name}'`).join(' | ')};

/** This pack's id, as \`apack.json\` declares it: what its sends stamp as \`Message.from\` */
export const packId = '${manifest.id}';

/** The ref of a feature this pack's code names */
export const ref = (name: FeatureName): FeatureRef => resolveName(name, packId);
`;
}

// A pack's own data directory, with its id bound — the same shape as `ref` above and as the sends in
// events.ts, so a pack never writes its own id and never reaches another pack's data.
export function generatePaths(context: GenerationContext): string {
  const { manifest } = context;
  return `${HEADER}
import { _packDataDir } from '@apackdev/sdk/utils';

/**
 * A directory this pack keeps data in, under its own namespace (\`pack-data/${manifest.id}/<name>\`).
 *
 * \`name\` is one directory: letters, digits, dot, dash and underscore, up to 64 characters. A separator or a
 * traversal throws, because the name used to be joined straight onto the directory Chromium also writes to.
 */
export const getDataDirPath = (name: string): string => _packDataDir('${manifest.id}', name);
`;
}

// Frontend helpers that take the names this pack's code writes: its own surfaces by feature id, those its
// dependencies declare as `<packId>/<featureId>`. Kept apart from events.ts, which backend systems import,
// because these reach the frontend SDK.
/**
 * `useView`, typed by the views this pack's features declare: a feature's name and a view's, with its arguments
 * and its result read off `PackViews` (declared in Vue-free `state.ts` so `pack-types.ts` can publish it without
 * dragging Vue into backend or facade bundles).
 */
function viewsFe(context: GenerationContext): { imports: string; code: string } | undefined {
  const views = viewEntries(context);
  if (views.length === 0) return undefined;
  const imports = `import { untypedUseView, type UseViewOptions, type ViewState } from '@apackdev/sdk/fe';
import type { ViewArgs, ViewResult } from '@apackdev/sdk/framework';
import type { MaybeRefOrGetter } from 'vue';
import type { PackViews } from './state.ts';`;
  const code = `
export type { PackViews };

/** A feature of this pack that declares views */
export type ViewFeatureName = keyof PackViews & string;

/**
 * What \`useView\` takes after the names: nothing for a view without arguments, else its arguments, or \`null\` or
 * \`undefined\` for none yet, and how to follow them
 */
export type ViewArgsParameter<Read> = ViewArgs<Read> extends undefined ? [] : [args: MaybeRefOrGetter<ViewArgs<Read> | null | undefined>, options?: UseViewOptions];

/**
 * One of this pack's views, live: its result now, and again after every commit that changes it, until the calling
 * scope is disposed — so it runs in a component's setup or an effect scope. Arguments may be a ref or a getter; a
 * change subscribes again, and \`null\` or \`undefined\` leaves the view idle until there is something to ask for.
 *
 * \`untypedUseView\` from \`@apackdev/sdk/fe\` is the escape hatch, for a view named by data or another pack's.
 */
export function useView<Feature extends ViewFeatureName, View extends keyof PackViews[Feature] & string>(
  feature: Feature,
  view: View,
  ...args: ViewArgsParameter<PackViews[Feature][View]>
): ViewState<ViewResult<PackViews[Feature][View]>> {
  return untypedUseView(ref(feature), view, ...args) as ViewState<ViewResult<PackViews[Feature][View]>>;
}
`;
  return { imports, code };
}

export function generateFe(context: GenerationContext): string {
  const { manifest, depSnapshots, root, depsWithSurfaces } = context;
  const features = packFeatures(manifest);
  const surfaceFeatures = features.filter((f) => f.surface);
  const views = viewsFe(context);
  if (!publishesSurfaceState(manifest, manifest.id)) {
    return views
      ? `${HEADER}
${views.imports}
import { ref } from './ref.ts';
${views.code}`
      : '';
  }
  const own = surfaceFeatures.map((f) => f.id);
  const surfaces = [...own, ...Object.keys(_mergeProvenance('surfaces', [...depSnapshots])).sort()].map((name) => `'${name}'`);

  // Each own surface's published state, from the same contract the inbox is read from. A feature that declares no
  // contract publishes nothing, and `never` is what a selector for it gets.
  const contracts = contractsOf(context, surfaceFeatures, 'surface');
  const stateImports = [...contracts]
    .map(
      ([id, contract]) => `import type { ${contract.exportName} as __state_contract_${id} } from '${toImportPath(root, contract.source)}';`,
    )
    .join('\n');
  const ownState = surfaceFeatures
    .map((f) => `  '${f.id}': ${contracts.has(f.id) ? `SurfaceStateOf<__state_contract_${f.id}>` : 'never'};`)
    .join('\n');
  const depState = depTypeImports(context, 'PackSurfaceState', depsWithSurfaces);
  const qualifiedState = depsWithSurfaces.map((depId) => `Qualified<'${depId}', ${depAlias(depId, 'PackSurfaceState')}>`);

  return `${HEADER}
import { _surfaceRunning, _readSurfaceData, untypedOpenSurface, _useSurfaceData, type SurfaceStateOf } from '@apackdev/sdk/fe';
${qualifiedState.length > 0 ? "import type { Qualified } from '@apackdev/sdk/events';\n" : ''}import type { Ref } from 'vue';
import type { SendableSurfaceEvents } from './events.ts';
import { ref } from './ref.ts';
${stateImports}
${depState.imports.join('\n')}
${views ? views.imports : ''}

/**
 * A surface as this pack's code names it: its own by feature id, a dependency's as \`<packId>/<featureId>\`.
 * A surface named by data (a link's target, a registered surface's \`id\`) opens through \`untypedOpenSurface\`
 * from \`@apackdev/sdk/fe\`, which checks it at runtime instead.
 */
export type SurfaceName = ${surfaces.join(' | ')};

/** Feature id → the state this pack's surface for that feature publishes (dependents name it \`${manifest.id}/<feature>\`). */
export type PackSurfaceState = {
${ownState}
};

/** A surface of this pack, whose actor is running whenever this pack's frontend is */
export type OwnSurfaceName = keyof PackSurfaceState & string;
${
  qualifiedState.length > 0
    ? `
/** A dependency's surface, whose frontend may still be loading */
type DependencySurfaceState = ${qualifiedState.join(' & ')};
export type DependencySurfaceName = keyof DependencySurfaceState & string;
`
    : ''
}
/**
 * Opens a surface and hands its actor \`event\` once it's running; throws if no such surface is registered.
 *
 * The events are the target's inbox, the same one \`sendToSurface\` takes — this delivers to that surface's actor
 * too, so leaving it open would be a second, unchecked door to what the inbox exists to declare. A pack's own
 * surfaces take their own feature's system's events as well, so a UI command a machine handles
 * (\`FLOW.SELECT\`, \`TAB.CREATE\`) needs declaring only where another pack sends it.
 */
export function openSurface<Name extends SurfaceName>(
  name: Name,
  event?: SendableSurfaceEvents[Name] | SendableSurfaceEvents[Name][],
): void {
  untypedOpenSurface(ref(name), event);
}

const OWN_SURFACES = new Set<string>([${own.map((id) => `'${id}'`).join(', ')}]);

/**
 * The ref to read at, checked where this pack's own surfaces are concerned. Their overloads say the value is never
 * \`undefined\`, and this is what keeps that true instead of handing back an \`undefined\` the type denies. A
 * dependency's may legitimately not be running yet, and reads as \`undefined\` until its frontend loads.
 *
 * **The spawn is the shell's, not the registration's**, which bounds where "never running is a bug" holds. The
 * shell starts a pack's surfaces when it handles the \`PACK_FRONTEND_LOADED\` it is sent *after*
 * \`registerPackFE\` hands them back — so inside a surface's own views the surface is certainly running, while a
 * component the host renders outside any of them (an app extension, an artifact viewer) can be drawn in
 * between. Inside Vue components, prefer \`useState\` from \`#generated/state-fe\`.
 */
function ownSurface(name: SurfaceName): string {
  const target = ref(name);
  if (OWN_SURFACES.has(name) && !_surfaceRunning(target)) {
    throw new Error(\`No surface is running at "\${target}", which is this pack's own. Inside that surface's own views this is a bug rather than a state to render. Use useState from #generated/state-fe inside Vue components.\`);
  }
  return target;
}

/**
 * A value from the state a surface publishes, followed until the calling scope is disposed — so it runs in a
 * component's setup or an effect scope, never inside a \`computed\`. The selector takes that surface's published
 * state, not a raw runtime snapshot.
 *
 * This pack's own surfaces are started before committing the pack frontend, so one of those is always running and the
 * value is never \`undefined\` (retaining its last value across reload/teardown). A dependency's frontend may still be
 * loading, so reading one of its surfaces gives \`undefined\` until it arrives — that is a state to render, not an error.
 */
export function useSurfaceState<Name extends OwnSurfaceName, TSelected>(name: Name, selector: (state: PackSurfaceState[Name]) => TSelected): Readonly<Ref<TSelected>>;${
    qualifiedState.length > 0
      ? `
export function useSurfaceState<Name extends DependencySurfaceName, TSelected>(name: Name, selector: (state: DependencySurfaceState[Name]) => TSelected): Readonly<Ref<TSelected | undefined>>;`
      : ''
  }
export function useSurfaceState(name: SurfaceName, selector: (state: never) => unknown): Readonly<Ref<unknown>> {
  return _useSurfaceData(ownSurface(name), selector, { retainOnStop: OWN_SURFACES.has(name) });
}

/** The same read, once, for code outside a reactive scope — a machine's action, an event handler. */
export function readSurfaceState<Name extends OwnSurfaceName, TSelected>(name: Name, selector: (state: PackSurfaceState[Name]) => TSelected): TSelected;${
    qualifiedState.length > 0
      ? `
export function readSurfaceState<Name extends DependencySurfaceName, TSelected>(name: Name, selector: (state: DependencySurfaceState[Name]) => TSelected): TSelected | undefined;`
      : ''
  }
export function readSurfaceState(name: SurfaceName, selector: (state: never) => unknown): unknown {
  return _readSurfaceData(ownSurface(name), selector);
}
${views ? views.code : ''}`;
}
