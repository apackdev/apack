import { packWindow } from '../../../../src/fe/index.ts';
import type { MachinesIn, OpenedWith, PackWindow } from '../../../../src/generated/index.ts';
import { packId, type PackFeatures } from './ref.ts';
import type { FeatureSettings, SettingsGroups } from './settings.ts';
import type { PackNet } from './state.ts';

interface SurfaceModules {
  notes: typeof import('../features/notes/fe/state.ts');
}
interface Parts {
  features: PackFeatures;
  machines: MachinesIn<SurfaceModules>;
  settings: FeatureSettings;
  settingsGroups: SettingsGroups;
  opened: OpenedWith<'notes' | 'memos', PackNet>;
}
export const { useFeature, useState, provide, useSettings, usePackSettings, useAppSettings, openSurface }: PackWindow<Parts> =
  packWindow<Parts>(packId);
