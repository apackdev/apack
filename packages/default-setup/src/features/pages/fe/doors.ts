// Stands in for the pack's `#generated/fe.ts` and `#generated/ref.ts` until a build writes those from `pack.ts`: the
// same functions, over what this feature declares alone.
import { untypedOpenSurface, useFeature as featureNamed, type FeatureClient } from '@apackdev/sdk/fe';
import { resolveName, type FeatureRef } from '@apackdev/sdk/ids';
import type { pages } from '../feature.ts';

export const ref = (feature: string): FeatureRef => resolveName(feature, 'pages');
export const useFeature = (name: 'pages'): FeatureClient<typeof pages> => featureNamed<typeof pages>(ref(name));
export const openSurface = untypedOpenSurface;
