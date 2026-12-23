// What the packs declare and which of them run, as this window holds it, with the lookups its surfaces, readers and
// shell make over the declarations. The frontends a window has loaded are `pack-store.ts`'s.
import type { NativePackDeclaration, PackCatalogView } from '@apackdev/sdk/framework';
import type { DeclaredPacksView } from '../features/packs/asks.ts';
import { artifactCatalogEntries } from '../packs/catalog-artifacts.ts';
import { blockCatalogEntries } from '../packs/catalog-blocks.ts';
import { dslCatalogEntries } from '../packs/catalog-dsl.ts';
import { eventCatalogEntries } from '../packs/catalog-events.ts';
import { frontendCatalogEntries } from '../packs/catalog-frontend.ts';
import { offerCatalogEntries } from '../packs/catalog-offers.ts';
import { referenceCatalogEntries } from '../packs/catalog-references.ts';
import { stepCatalogEntries } from '../packs/catalog-steps.ts';
import { nativeSurfaceCatalogEntries, surfaceCatalogEntries } from '../packs/catalog-surfaces.ts';
import type { DeclaredPacks, DslDefinitions } from '../packs/catalog-types.ts';
import { captureData } from '../packs/captured-data.ts';
import type { LoadedPackEntry } from '../packs/layout-types.ts';
import { createFollowed, type FollowView } from './followed.ts';
import { nativeFrontendDeclarationProblem } from './frontend-admission.ts';

const project = (packs: DeclaredPacksView) => ({
  packs,
  surfaces: surfaceCatalogEntries(packs),
  offers: offerCatalogEntries(packs, packs.running),
  references: referenceCatalogEntries(packs),
  frontend: frontendCatalogEntries(packs),
  steps: stepCatalogEntries(packs),
  artifacts: artifactCatalogEntries(packs),
  blocks: blockCatalogEntries(packs),
  events: eventCatalogEntries(packs),
});

/** Follows a view, and freezes what it is told, so that nothing a component is handed of it is made reactive or changed */
const captured =
  <T>(follow: FollowView<T>): FollowView<T> =>
  (next, over) =>
    follow((value) => next(captureData(value)), over);

/**
 * The packs as the packs feature's views tell them. `native` is what this window has whether or not it is connected: the
 * host's own
 */
export function createWindowPackCatalog(
  follow: { catalog: FollowView<DeclaredPacksView>; dslDefinitions: FollowView<DslDefinitions> },
  native: readonly NativePackDeclaration[] = [],
) {
  for (const declaration of native) {
    const problem = nativeFrontendDeclarationProblem(declaration);
    if (problem) throw new Error(`Invalid native declarations: ${problem}`);
  }
  const own: DeclaredPacks = { native: captureData(native), packs: [], problems: [], sourcePacks: [] };
  const local = { surfaces: nativeSurfaceCatalogEntries(own.native), events: eventCatalogEntries(own) };
  const packs = createFollowed('pack-catalog', captured(follow.catalog));

  // Megabytes of text, which only an editor of scripts reads: followed from when the first one asks, for as long as the
  // window lives. What became of it is in the log, and an editor that goes without it completes less
  const definitions = createFollowed('dsl-definitions', captured(follow.dslDefinitions));
  let isConnected = false;
  let areDefinitionsAsked = false;
  const followDefinitions = () => {
    if (isConnected && areDefinitionsAsked) definitions.connect().catch(() => {});
  };

  let projected: ReturnType<typeof project> | undefined;
  const projection = () => {
    const declared = packs.value();
    if (declared && projected?.packs !== declared) projected = project(declared);
    return projected;
  };

  const { status } = packs;
  const subscribe = (listener: () => void) => {
    const onDefinitions = () => {
      if (definitions.status() === 'ready') listener();
    };
    const stops = [packs.subscribe(listener), definitions.subscribe(onDefinitions)];
    return () => stops.forEach((stop) => stop());
  };
  const catalog: PackCatalogView = {
    status,
    subscribe,
    references: () => projection()?.references ?? [],
    frontend: () => projection()?.frontend ?? [],
    steps: () => projection()?.steps ?? [],
    artifacts: () => projection()?.artifacts ?? [],
    blocks: () => projection()?.blocks ?? [],
    dsl() {
      if (!areDefinitionsAsked) {
        areDefinitionsAsked = true;
        followDefinitions();
      }
      const declared = packs.value();
      return declared ? dslCatalogEntries(declared, definitions.value() ?? {}) : [];
    },
    events: () => projection()?.events ?? local.events,
  };

  return {
    catalog,
    status,
    subscribe,
    /** Resolves once the window has what the packs declare */
    connect(): Promise<void> {
      isConnected = true;
      const connected = packs.connect();
      followDefinitions();
      return connected;
    },
    disconnect(): void {
      isConnected = false;
      definitions.disconnect();
      packs.disconnect();
    },
    surfaces: () => projection()?.surfaces ?? local.surfaces,
    offers: () => projection()?.offers ?? [],
    declared: (): DeclaredPacks | undefined => packs.value(),
    /** The packs the backend runs, the ones the app ships first */
    running: (): readonly LoadedPackEntry[] => packs.value()?.running ?? [],
  };
}
