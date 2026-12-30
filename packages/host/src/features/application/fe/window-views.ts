// The views that features have for the whole window (`attention` and `underWay` of a definition), followed in every feature
// that has the one asked for.
import type { _WindowView, ViewUpdate } from '@apackdev/sdk/framework';
import type { FeatureOffers } from '../../../packs/offers.ts';
import type { ShellCatalog, ShellOptions } from './types.ts';

export const featuresWith = (view: _WindowView, catalog: Pick<ShellCatalog, 'offers'>): readonly FeatureOffers[] =>
  catalog.offers().filter(({ views }) => views.includes(view));

/** Hears it from each feature that has it, for as long as its pack runs, until what this returns is called */
export function followInEach(
  view: _WindowView,
  { catalog, client }: { catalog: Pick<ShellCatalog, 'offers' | 'subscribe'>; client: Pick<ShellOptions['client'], 'watchView'> },
  heard: (from: FeatureOffers, update: ViewUpdate) => void,
): () => void {
  const following = new Map<string, () => void>();
  const follow = () => {
    const features = featuresWith(view, catalog);
    for (const [ref, stop] of following) {
      if (features.some((feature) => feature.ref === ref)) continue;
      stop();
      following.delete(ref);
    }
    for (const feature of features) {
      if (following.has(feature.ref)) continue;
      following.set(
        feature.ref,
        client.watchView({ ref: feature.ref, view, args: {} }, (update) => heard(feature, update)),
      );
    }
  };
  follow();
  const stopCatalog = catalog.subscribe(follow);
  return () => {
    stopCatalog();
    for (const stop of following.values()) stop();
  };
}
