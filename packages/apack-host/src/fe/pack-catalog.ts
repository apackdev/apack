// Which packs there are, what each says of itself and which of them run, as this window holds it. The frontends it has loaded
// are `pack-store.ts`'s.
import type { DslDefinitions, PackCatalogView, PackManifest } from '@apackdev/sdk/framework';
import type { PackCatalogUpdate } from '../features/packs/asks.ts';
import { captureData } from '../packs/captured-data.ts';
import type { LoadedPackEntry } from '../packs/layout-types.ts';
import { featureOffers } from '../packs/offers.ts';
import { createFollowed, type FollowView } from './followed.ts';
import { declaredSurfaces } from './surface-selection.ts';

/** Follows a view, and freezes what it is told, so that nothing a component is handed of it is made reactive or changed */
const captured =
  <T>(follow: FollowView<T>): FollowView<T> =>
  (next, over) =>
    follow((value) => next(captureData(value)), over);

const read = (update: PackCatalogUpdate) => ({
  update,
  surfaces: declaredSurfaces(update.packs),
  offers: featureOffers(update.packs, update.running),
});

/** The packs as the packs feature's views tell them, and until they have told, the app's own alone */
export function createWindowPackCatalog(
  follow: { catalog: FollowView<PackCatalogUpdate>; dslDefinitions: FollowView<DslDefinitions> },
  own: PackManifest,
) {
  const packs = createFollowed('pack-catalog', captured(follow.catalog));
  let current = read(captureData({ packs: [{ manifest: own, enabled: true }], running: [] }));
  const known = () => {
    const update = packs.value();
    if (update && update !== current.update) current = read(update);
    return current;
  };

  // Megabytes of text, which only an editor of scripts reads: followed from when the first one asks, for as long as the
  // window lives. What became of it is in the log, and an editor that goes without it completes less
  const definitions = createFollowed('dsl-definitions', captured(follow.dslDefinitions));
  let isConnected = false;
  let areDefinitionsAsked = false;
  const followDefinitions = () => {
    if (isConnected && areDefinitionsAsked) definitions.connect().catch(() => {});
  };

  return {
    status: packs.status,
    subscribe(listener: () => void): () => void {
      const onDefinitions = () => {
        if (definitions.status() === 'ready') listener();
      };
      const stops = [packs.subscribe(listener), definitions.subscribe(onDefinitions)];
      return () => stops.forEach((stop) => stop());
    },
    packs: () => known().update.packs,
    dslDefinitions(): DslDefinitions {
      if (!areDefinitionsAsked) {
        areDefinitionsAsked = true;
        followDefinitions();
      }
      return definitions.value() ?? {};
    },
    surfaces: () => known().surfaces,
    offers: () => known().offers,
    /** The packs the backend runs, the ones the app ships first */
    running: (): readonly LoadedPackEntry[] => known().update.running,
    /** Resolves once the window has what the packs say */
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
  } satisfies PackCatalogView & Record<string, unknown>;
}
