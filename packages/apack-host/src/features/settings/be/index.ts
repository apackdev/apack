// The app's settings, as a program that composes the app reaches them: the store, what tells the features when theirs
// change, and what checks a backup's settings and a pack's defaults. The rest (the pure operations, the row's entity type,
// the lookup kind) is this feature's own, and its own code imports it by path.
export { createSettingsStore, type SettingsDocument } from './store.ts';
export { tellFeaturesTheirSettings } from './tell-features.ts';
export { createSettingsBackupValidator } from './backup.ts';

export { compileSettingsCatalog } from '../validation.ts';
export { settingsDefinitionProblems } from '../compile.ts';
