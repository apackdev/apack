// Framework
export type { HostLifecycleEvents } from './framework/index.ts';

// Types
export {
  EARS,
  _withSdkIndexes,
  type AppProject,
  type AppSettings,
  settingsTargetPath,
  type SettingUpdate,
  type SettingsHandle,
  type SettingsTarget,
  type SettingsDocument,
  type SettingsOverrides,
  type SettingsWriteCondition,
  type SettingsSnapshot,
  type SettingsProblem,
  type SettingsRecovery,
  type SettingsRecoveryRequest,
  type SettingsWriteResult,
} from './types/index.ts';

// Designations
export { getDesignated, hasDesignation } from './designations/index.ts';

// What shows an artifact, by its type
export type { ArtifactItem } from './artifacts/index.ts';
// What shows a block of an answer, by its type
export { type BlockDefinition, blockRegistry } from './blocks/index.ts';
