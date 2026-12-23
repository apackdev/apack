import type { PackSettings, SettingsIn } from '../../../../src/generated/index.ts';
import { _packSettings } from '../../../../src/services/index.ts';
import { packId } from './ref.ts';

export interface FeatureSettings {
  notes: SettingsIn<typeof import('../features/notes/settings.ts')>;
  memos: SettingsIn<typeof import('../features/memos/feature.ts'), 'memos'>;
}
export interface SettingsGroups {
  assistant: (typeof import('../settings.ts'))['assistant'];
}
export const { settingsOf, packSettingsOf, ownSecrets }: PackSettings<FeatureSettings, SettingsGroups> = _packSettings<
  FeatureSettings,
  SettingsGroups
>(packId);
