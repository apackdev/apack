// What the packs that run have for the whole window: commands for the palette, a search, what waits for the person, and
// what would end with the app.
import type { PaletteEntry } from '@apackdev/sdk/define';
import { _WINDOW_VIEWS, type _WindowView, type CatalogPack } from '@apackdev/sdk/framework';
import { resolveName, type FeatureRef } from '@apackdev/sdk/define';

export interface FeatureOffers {
  readonly ref: FeatureRef;
  /** Its surface's name, and its own id where it draws none */
  readonly label: string;
  readonly palette: readonly PaletteEntry[];
  /** It answers the command `search` */
  readonly isSearched: boolean;
  /** The views it has for the window, by the names they are followed under */
  readonly views: readonly _WindowView[];
}

/** They are known from the manifests, so a window has them before it has loaded any of the packs' code */
export function featureOffers(packs: readonly CatalogPack[], running: ReadonlyArray<{ readonly id: string }>): readonly FeatureOffers[] {
  const ids = new Set(running.map(({ id }) => id));
  return packs.flatMap(({ manifest }) =>
    ids.has(manifest.id)
      ? Object.entries(manifest.features).map(([id, feature]): FeatureOffers => ({
          ref: resolveName(id, manifest.id),
          label: feature.surface?.label ?? id,
          palette: feature.surface?.palette ?? [],
          isSearched: feature.search === true,
          views: _WINDOW_VIEWS.filter((view) => feature[view]),
        }))
      : [],
  );
}
