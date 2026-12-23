// What the packs that run offer the whole window: commands, a search, and what waits for the person. A pack's build writes
// it down, so a window has it before any of the pack's code.
import { resolveName } from '@apackdev/sdk/ids';
import type { DeclaredPacks, FeatureOffers } from './catalog-types.ts';

export function offerCatalogEntries({ packs }: DeclaredPacks, running: readonly { readonly id: string }[]): readonly FeatureOffers[] {
  const ids = new Set(running.map(({ id }) => id));
  return packs.flatMap(({ snapshot: { manifest } }) =>
    Object.entries((ids.has(manifest.id) && manifest.definition?.features) || {}).map(
      ([id, { surface, search, attention }]): FeatureOffers => ({
        ref: resolveName(id, manifest.id),
        label: surface?.label ?? id,
        palette: surface?.palette ?? [],
        isSearched: search === true,
        hasAttention: attention === true,
      }),
    ),
  );
}
