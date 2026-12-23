import { resolveName, type FeatureRef } from '../../../../src/ids/index.ts';
import type { memos } from '../features/memos/feature.ts';
import type { notes } from '../features/notes/feature.ts';

export const packId = 'mini';
export interface PackFeatures {
  notes: typeof notes;
  memos: typeof memos;
}
export const ref = (feature: keyof PackFeatures): FeatureRef => resolveName(feature, packId);
