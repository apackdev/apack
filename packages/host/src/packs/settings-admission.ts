import type { PackManifest } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { compileSettingsCatalog } from '../features/settings/validation.ts';
import { settingsCatalogOf } from './catalog.ts';

/** Throws when a setting of the pack wouldn't take what the user chose for it (`overrides`), as an earlier version of it may have let them */
export function assertPackSettings(manifest: PackManifest, overrides: unknown): void {
  try {
    compileSettingsCatalog(settingsCatalogOf([{ manifest }])).validate(overrides);
  } catch (error) {
    throw new Error(`Pack "${manifest.id}" settings were refused: ${errorMessage(error)}`);
  }
}
