// The app's settings, as a program that composes the app reaches them: what the app declares of its own, the store, what
// tells the features when theirs change, and the document check the Settings view runs before it offers to save. The
// rest — the pure operations, the row's entity type, the lookup kind — is this feature's own, and its own code imports
// it by path.
export { appSettingsDefinition } from './app-definition.ts';
export { createSettingsStore, type SettingsDocument, type SettingsStore } from './store.ts';
export { settingsProblems, SettingsRefusedError } from '../document.ts';
export { tellFeaturesTheirSettings } from './tell-features.ts';
export { createSettingsBackupValidator } from './backup.ts';

export { compileSettingsCatalog } from '../validation.ts';
export {
  compileSettingsDefinition,
  nativeDeclarationSettingsProblem,
  settingsDeclarationDiagnostics,
  SettingsDefaultsError,
  type SettingsDeclarationContainer,
} from '../compile.ts';
