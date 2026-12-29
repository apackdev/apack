/** A store a backup can hold: the database, or the run history. API keys are never backed up. */
export type BackupDatabase = 'database' | 'runHistory';

export interface BackupSummary {
  timestamp: number;
  databases: BackupDatabase[];
  /** Bytes, of everything in its folder */
  size: number;
  hasMedia: boolean;
  /** The apack that made it; missing from backups made before this was recorded */
  appVersion?: string;
}

/** An entity type that no pack here declares, and how many rows of it there are */
export interface UnknownEntityType {
  type: string;
  count: number;
  /** The name of the pack that declared it where the backup was made. Missing when none did even then */
  pack?: string;
}

/** What a backup brought back */
export interface RestoredBackup {
  databases: BackupDatabase[];
  /** Stores the backup listed with no folder to restore: the app's own stay as they are */
  missingDatabases: BackupDatabase[];
  /** Rows of a pack that ran when the backup was made and doesn't now. They are kept, and nothing reads them until it does again */
  unknownEntityTypes: UnknownEntityType[];
}

/**
 * Whole-app data administration: reset it, back it up and restore a backup. The host implements it.
 */
export interface AppDataService {
  /**
   * Resets the whole app: deletes all stored data, the media and the keys, then runs each pack's init hook, the boot
   * apply and the app migrations. Onboarding starts over.
   *
   * Refused with `AppDataBusyError`, having changed nothing, while the data is being backed up or replaced or a pack is
   * being installed or changed. Any other error is a reset that began: some of the data is already gone.
   */
  reset(): Promise<void>;
  /**
   * Copies the database and the media, and the run history when asked, into a new folder in `targetPath`, called `name` or by
   * the time. Returns its path. Refused with `BackupExistsError` when there is something of that name, which stays as it is,
   * and with `AppDataBusyError` while the data is being replaced.
   */
  exportBackup(targetPath: string, options?: { name?: string; withRunHistory?: boolean }): Promise<string>;
  /**
   * Replaces stored data with a backup and reloads the in-memory database from it. On failure the
   * previous data is restored and reloaded, and the error is rethrown. When the app ends before it is answered, the next
   * start puts the previous data back.
   *
   * A backup holding stores this apack doesn't have (one a newer version made) is refused with
   * `UnknownBackupDatabasesError`, since restoring it would replace the user's data with an incomplete copy.
   * `skipUnknownDatabases` imports it anyway, without those stores, once the user has said so.
   */
  importBackup(backupPath: string, options?: { skipUnknownDatabases?: boolean }): Promise<RestoredBackup>;
  /** What a backup says of itself, or null when `backupPath` isn't one that can be restored */
  readBackupSummary(backupPath: string): Promise<BackupSummary | null>;
}

/**
 * The app's data could not be backed up, reset or replaced now, because something else is done with all of it, or a pack
 * is being installed or changed. Nothing was touched, which is what tells it from an operation that began and failed
 * partway, so a caller may simply ask again once the other work has finished.
 */
export class AppDataBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AppDataBusyError';
  }
}

/** A backup is to be made where there is something already: an earlier backup, which would be mixed with this one */
export class BackupExistsError extends Error {
  constructor(path: string) {
    super(`${path} already exists. Choose another name for the backup.`);
    this.name = 'BackupExistsError';
  }
}

/**
 * A backup holds stores this apack doesn't have, so restoring it would replace the user's data with an
 * incomplete copy of it. The app asks the user before importing it without them; `apack db import` takes
 * `--skip-unknown`.
 */
export class UnknownBackupDatabasesError extends Error {
  readonly databases: string[];
  constructor(databases: string[]) {
    super(
      `The backup holds data this apack doesn't have: ${databases.join(', ')}. It was made by a newer apack, and importing it would replace your data with an incomplete copy.`,
    );
    this.name = 'UnknownBackupDatabasesError';
    this.databases = databases;
  }
}
