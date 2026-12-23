// Stands in for the pack's `#generated` doors until a build writes those from `pack.ts`: the same functions, over what
// Scripts declares alone. Then each import of it names the generated module that has the function.
import { packEars } from '@apackdev/sdk/ears';
import { packSends } from '@apackdev/sdk/events';
import type { EntitiesIn, NetOf, PackEars, PackSends, PackSettings, SchemaOf, SettingsIn } from '@apackdev/sdk/generated';
import { services } from '@apackdev/sdk/services';

/** The features, by id */
export interface PackFeatures {
  scripts: (typeof import('./feature.ts'))['scripts'];
}
interface FeatureSettings {
  scripts: SettingsIn<typeof import('./settings.ts')>;
}
interface PackSchema extends SchemaOf<EntitiesIn<typeof import('./entities.ts')>, {}, never, never> {}
interface PackNet extends NetOf<PackFeatures, {}, {}> {}

export const packId = 'flows';
export const { query, create, update, write }: PackEars<PackSchema> = packEars<PackSchema>();
export const settingsOf: PackSettings<FeatureSettings, {}>['settingsOf'] = (feature) => {
  const target = { kind: 'feature', featureRef: `${packId}/${feature}` } as const;
  return {
    get: () => services.settings.get(target),
    set: ({ path, value, condition }) => services.settings.set(target, path, value, condition),
    reset: (path) => services.settings.reset(target, path),
    onChange: (listener) => services.settings.onChange(() => listener(services.settings.get(target))),
  };
};
export const { ask }: PackSends<PackNet> = packSends<PackNet>(packId);
