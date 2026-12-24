// What the packs that run have for the whole window: commands for the palette, a search, and what waits for the person.
import type { PaletteEntry } from '@apackdev/sdk/define';
import type { CatalogPack } from '@apackdev/sdk/framework';
import { resolveName, type FeatureRef } from '@apackdev/sdk/define';

export interface FeatureOffers {
  readonly ref: FeatureRef;
  /** Its surface's name, and its own id where it draws none */
  readonly label: string;
  readonly palette: readonly PaletteEntry[];
  /** It answers the command `search` */
  readonly isSearched: boolean;
  /** It has the view `attention` */
  readonly hasAttention: boolean;
}

/** They are known from the manifests, so a window has them before it has loaded any of the packs' code */
export function featureOffers(packs: readonly CatalogPack[], running: ReadonlyArray<{ readonly id: string }>): readonly FeatureOffers[] {
  const ids = new Set(running.map(({ id }) => id));
  return packs.flatMap(({ manifest }) =>
    ids.has(manifest.id)
      ? Object.entries(manifest.features).map(([id, { surface, search, attention }]): FeatureOffers => ({
          ref: resolveName(id, manifest.id),
          label: surface?.label ?? id,
          palette: surface?.palette ?? [],
          isSearched: search === true,
          hasAttention: attention === true,
        }))
      : [],
  );
}
