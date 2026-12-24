import type { SettingsDefinition } from './settings-definition.ts';
import { _boundBackendHost } from '../runtime/backend-port.ts';

/** What settings there are, of the app and of every pack there is, one that is switched off among them */
export interface SettingsCatalog {
  readonly revision: number;
  readonly app: SettingsDefinition;
  readonly packs: Readonly<Record<string, Readonly<Record<string, SettingsDefinition>>>>;
  readonly features: Readonly<Record<string, SettingsDefinition>>;
}

export function getSettingsCatalog(): SettingsCatalog {
  return _boundBackendHost().packs.settingsCatalog();
}
