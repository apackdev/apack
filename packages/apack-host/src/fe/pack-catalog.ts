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
import type { DeclaredPacks } from '../packs/catalog-types.ts';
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
  dsl: dslCatalogEntries(packs),
  events: eventCatalogEntries(packs),
});

/** The packs as `follow` tells them. `native` is what this window has whether or not it is connected: the host's own */
export function createWindowPackCatalog(follow: FollowView<DeclaredPacksView>, native: readonly NativePackDeclaration[] = []) {
  for (const declaration of native) {
    const problem = nativeFrontendDeclarationProblem(declaration);
    if (problem) throw new Error(`Invalid native declarations: ${problem}`);
  }
  const own: DeclaredPacks = { native: captureData(native), packs: [], problems: [], sourcePacks: [] };
  const local = { surfaces: nativeSurfaceCatalogEntries(own.native), events: eventCatalogEntries(own) };
  // Frozen, so that nothing a component is handed of it is made reactive or changed
  const packs = createFollowed<DeclaredPacksView>('pack-catalog', (next, over) => follow((value) => next(captureData(value)), over));

  let projected: ReturnType<typeof project> | undefined;
  const projection = () => {
    const declared = packs.value();
    if (declared && projected?.packs !== declared) projected = project(declared);
    return projected;
  };

  const { status, subscribe, connect, disconnect } = packs;
  const catalog: PackCatalogView = {
    status,
    subscribe,
    references: () => projection()?.references ?? [],
    frontend: () => projection()?.frontend ?? [],
    steps: () => projection()?.steps ?? [],
    artifacts: () => projection()?.artifacts ?? [],
    blocks: () => projection()?.blocks ?? [],
    dsl: () => projection()?.dsl ?? [],
    events: () => projection()?.events ?? local.events,
  };

  return {
    catalog,
    status,
    subscribe,
    connect,
    disconnect,
    surfaces: () => projection()?.surfaces ?? local.surfaces,
    offers: () => projection()?.offers ?? [],
    declared: (): DeclaredPacks | undefined => packs.value(),
    /** The packs the backend runs, the ones the app ships first */
    running: (): readonly LoadedPackEntry[] => packs.value()?.running ?? [],
  };
}
