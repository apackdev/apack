// Stands in for the pack's `#generated` doors until a build writes those from `pack.ts`: the same functions, over what Flows
// and Scripts declare alone. Then each import of it names the generated module that has the function.
import { packEars } from '@apackdev/sdk/ears';
import type { BaseEntity } from '@apackdev/sdk/ears';
import type { NewOf, RowOf } from '@apackdev/sdk/define';
import { packSends } from '@apackdev/sdk/events';
import type {
  EntitiesIn,
  FlowEventsIn,
  NetOf,
  PackEars,
  PackEarsSchema,
  PackSends,
  PackSettings,
  SettingsIn,
} from '@apackdev/sdk/generated';
import { resolveName } from '@apackdev/sdk/ids';
import { services } from '@apackdev/sdk/services';
import { forNet } from '@apackdev/state';

/** The features, by id */
export interface PackFeatures {
  flows: (typeof import('../flows/next/feature.ts'))['flows'];
  scripts: (typeof import('./feature.ts'))['scripts'];
}
export interface FeatureSettings {
  flows: SettingsIn<typeof import('../flows/next/settings.ts')>;
  scripts: SettingsIn<typeof import('./settings.ts')>;
}
interface SystemContracts {
  flows: import('../flows/next/be/contract.ts').Contract;
}
interface Entities extends EntitiesIn<typeof import('#features/flows/next/entities.ts')>, EntitiesIn<typeof import('./entities.ts')> {}
// Without the SDK's own entities, one of which is another `Flow` until the old engine goes
interface PackSchema extends PackEarsSchema {
  shapes: { [Name in keyof Entities]: RowOf<Entities[Name]> };
  created: { [Name in keyof Entities]: BaseEntity & NewOf<Entities[Name]> };
  names: keyof Entities & string;
  relKinds: never;
  weightedKinds: never;
  roles: never;
  rankIndexes: never;
}
export interface PackNet extends NetOf<PackFeatures, SystemContracts, {}> {}
interface FlowEvents extends FlowEventsIn<typeof import('#features/flows/next/flow-events.ts')> {}

export const packId = 'flows';
export const { query, create, update, write, now }: PackEars<PackSchema> = packEars<PackSchema>();
export const settingsOf: PackSettings<FeatureSettings, {}>['settingsOf'] = (feature) => {
  const target = { kind: 'feature', featureRef: `${packId}/${feature}` } as const;
  return {
    get: () => services.settings.get(target),
    set: ({ path, value, condition }) => services.settings.set(target, path, value, condition),
    reset: (path) => services.settings.reset(target, path),
    onChange: (listener) => services.settings.onChange(() => listener(services.settings.get(target))),
  };
};
export const { tell, ask, emitFlowEvent }: PackSends<PackNet, FlowEvents> = packSends<PackNet, FlowEvents>(packId);
export const state: ReturnType<typeof forNet<PackNet>> = forNet<PackNet>((name) => resolveName(name, packId));
