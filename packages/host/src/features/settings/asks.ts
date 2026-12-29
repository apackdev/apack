// What a window asks the app's settings to do, and what it follows of them. A leaf both halves of the feature read.
import type { BackupSummary, RestoredBackup } from '@apackdev/sdk/services';
import type { SettingsRecovery, SettingsRecoveryRequest, SettingsSnapshot, SettingsTarget, SettingsWriteCondition } from '@apackdev/sdk';
import type { HostFeature } from '../commands.ts';

/** `follow('host/settings', 'snapshot')`: the settings as they apply, or, while the stored ones are invalid, what is wrong with them */
export type SettingsView = { snapshot: SettingsSnapshot } | { recovery: SettingsRecovery };

/** When something that was done with all of the data ended, and what came of it: nothing when there was a `problem` */
export type DataEnd<Result> = { readonly at: number } & ({ readonly result: Result } | { readonly problem: string });

/** What is done with all of the app's data at once, which every window shows: one thing at a time, and how the last of each ended */
export interface DataWork {
  readonly doing?: 'backup' | 'restore' | 'reset';
  /** The last backup since the app started, by its folder */
  readonly backup?: DataEnd<string>;
  /** The last restore since the app started, or the one that it found cut short as it did */
  readonly restore?: DataEnd<RestoredBackup>;
  /** Only one that failed is seen: the app starts over after another */
  readonly reset?: DataEnd<undefined>;
}

export type SettingsViews = {
  snapshot(): SettingsView;
  /** What the backup in a folder says of itself, or null when there is none in it that can be restored */
  backup(args: { folder: string }): BackupSummary | null;
  dataWork(): DataWork;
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

/**
 * What is done with all of the app's data at once, refused as `busy` while something else is (`DataWork`). A `folder` is as a
 * person writes one, with `~` for their own
 */
export type DataAsks = {
  /** Empties the app: its data, its settings, its media and its keys. The app starts over once it is answered */
  resetApp: { args: {}; answer: void; refuses: 'busy' };
  /**
   * Copies the app's data into a new folder in `folder`, called `name` or by the time, and answers its path. The history of
   * its runs goes along when asked for, and the API keys never do
   */
  exportBackup: { args: { folder: string; name?: string; withRunHistory?: boolean }; answer: string; refuses: 'busy' | 'folder' | 'name' };
  /** Puts a backup in the place of the app's data. One that holds what this apack has no store for has to be asked for without that */
  importBackup: {
    args: { folder: string; skipUnknownDatabases?: boolean };
    answer: RestoredBackup;
    refuses: { 'busy': {}; 'folder': {}; 'unknown-databases': { databases: string[] } };
  };
};

export type SettingsAsks = SettingsChanges & DataAsks;

/** The feature as its page has it: `useFeature<SettingsFeature>('host/settings')` */
export type SettingsFeature = HostFeature<SettingsAsks, SettingsViews>;
