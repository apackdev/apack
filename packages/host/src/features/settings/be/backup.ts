import type { Ears } from '@apackdev/sdk/ears';
import type { SettingsCatalog } from '@apackdev/sdk/framework';
import { storedSettings } from '../../../database/settings-row.ts';
import { compileSettingsCatalog } from '../validation.ts';

/** Validate copied preferences, read from the backup's files, without changing live data. */
export function createSettingsBackupValidator(catalog: SettingsCatalog): (ears: Ears) => void {
  const validation = compileSettingsCatalog(catalog);
  return (ears) => validation.validate(storedSettings(ears));
}
