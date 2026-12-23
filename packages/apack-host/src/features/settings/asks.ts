// What a window asks the app's settings to do, and what it follows of them. A leaf both halves of the feature read.
import type {
  SettingsRecovery,
  SettingsRecoveryRequest,
  SettingsSnapshot,
  SettingsTarget,
  SettingsWriteCondition,
} from '@apackdev/sdk/types';

/** `follow('host/settings', 'snapshot')`: the settings as they apply, or, while the stored ones are invalid, what is wrong with them */
export type SettingsView = { snapshot: SettingsSnapshot } | { recovery: SettingsRecovery };

/** A change that stored nothing, and why: the store's reasons, each the user's to fix */
type Refusable = { answer: void; refuses: { refused: { problems: string[] } } };

/** A change is answered once the windows following the settings have been shown it, so its answer carries no settings */
export type SettingsAsks = {
  update: { args: { target: SettingsTarget; path: readonly string[]; value: unknown; condition?: SettingsWriteCondition } } & Refusable;
  /** One setting, by its `path` in the target, or everything the target holds */
  reset: { args: { target: SettingsTarget; path?: readonly string[] } } & Refusable;
  resetAll: { args: {} } & Refusable;
  /** Every setting at once, as the JSON editor saves them */
  replace: { args: { data: unknown; condition?: SettingsWriteCondition } } & Refusable;
  /** Resets stored values the declarations reject, which the app then restarts without */
  recover: { args: { request: SettingsRecoveryRequest } } & Refusable;
  /** Empties the app: its data, its settings and its keys. The app starts over once it is answered */
  resetApp: { args: {}; answer: void; refuses: 'busy' };
};
