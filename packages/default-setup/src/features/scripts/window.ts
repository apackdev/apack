// Stands in for the pack's `#generated/fe` and `#generated/ref`, as `doors.ts` does for what the backend takes from there.
import { packWindow, untypedOpenSurface } from '@apackdev/sdk/fe';
import type { PackWindow } from '@apackdev/sdk/generated';
import { resolveName } from '@apackdev/sdk/ids';
import type { FeatureSettings, PackFeatures } from './doors.ts';

interface Parts {
  features: PackFeatures;
  machines: {};
  settings: FeatureSettings;
  settingsGroups: {};
  opened: {};
}

const packId = 'flows';
export const { useFeature, useSettings }: PackWindow<Parts> = packWindow<Parts>(packId);

/** Opens a page of the pack at one of its places, from another page */
export const openPlace = (feature: keyof PackFeatures, name: string, params: object): void =>
  untypedOpenSurface(resolveName(feature, packId), { type: 'PAGE.GO', name, params });
