// What a window asks the app's settings to do, and what it follows of them. A leaf both halves of the feature read.
import type { BackupSummary, RestoredBackup } from '@apackdev/sdk/services';
import type {
  SettingsRecovery,
  SettingsRecoveryRequest,
  SettingsSnapshot,
  SettingsTarget,
  SettingsWriteCondition,
} from '@apackdev/sdk/types';
import type { HostFeature } from '../commands.ts';

/** `follow('host/settings', 'snapshot')`: the settings as they apply, or, while the stored ones are invalid, what is wrong with them */
export type SettingsView = { snapshot: SettingsSnapshot } | { recovery: SettingsRecovery };

export type SettingsViews = {
  snapshot(): SettingsView;
  /** What the backup in a folder says of itself, or null when there is none in it that can be restored */
  backup(args: { folder: string }): BackupSummary | null;
};

/** A change that stored nothing, and why: the store's reasons, each the user's to fix */
type Refusable = { answer: void; refuses: { refused: { problems: string[] } } };

/** A change is answered once the windows following the settings have been shown it, so its answer carries no settings */
export type SettingsChanges = {
  update: { args: { target: SettingsTarget; path: readonly string[]; value: unknown; condition?: SettingsWriteCondition } } & Refusable;
  /** One setting, by its `path` in the target, or everything the target holds */
  reset: { args: { target: SettingsTarget; path?: readonly string[] } } & Refusable;
  resetAll: { args: {} } & Refusable;
  /** Every setting at once, as the JSON editor saves them */
  replace: { args: { data: unknown; condition?: SettingsWriteCondition } } & Refusable;
  /** Resets stored values the declarations reject, which the app then restarts without */
  recover: { args: { request: SettingsRecoveryRequest } } & Refusable;
};

/** What is done with all of the app's data at once. A `folder` is as a person writes one, with `~` for their own */
export type DataAsks = {
  /** Empties the app: its data, its settings and its keys. The app starts over once it is answered */
  resetApp: { args: {}; answer: void; refuses: 'busy' };
  /**
   * Copies the app's data into a new folder in `folder`, called `name` or by the time, and answers its path. The history of
   * its runs goes along when asked for, and the API keys never do
   */
  exportBackup: { args: { folder: string; name?: string; withRunHistory?: boolean }; answer: string; refuses: 'folder' | 'name' };
  /** Puts a backup in the place of the app's data. One that holds what this apack has no store for has to be asked for without that */
  importBackup: {
    args: { folder: string; skipUnknownDatabases?: boolean };
    answer: RestoredBackup;
    refuses: { 'folder': {}; 'busy': {}; 'unknown-databases': { databases: string[] } };
  };
};

export type SettingsAsks = SettingsChanges & DataAsks;

/** The feature as its page has it: `useFeature<SettingsFeature>('host/settings')` */
export type SettingsFeature = HostFeature<SettingsAsks, SettingsViews>;
