import fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import path from 'node:path';
import { createLogger } from '@apackdev/sdk/events';
import type { EarsEngine } from '@elmdb/ears';
import { DATABASE_FORMAT } from '@elmdb/ears/database';
import type { Ears } from '@apackdev/sdk/ears';
import { readDatabase } from '../database/open.ts';
import { entryExists, syncTreeMeanwhile } from '../durable-file.ts';
import type { PackManifest } from '@apackdev/sdk/framework';
import {
  BackupExistsError,
  UnknownBackupDatabasesError,
  type BackupSummary,
  type RestoredBackup,
  type UnknownEntityType,
} from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import {
  DATABASE_NAMES,
  endRestore,
  placeMedia,
  putBackMedia,
  recordRestore,
  restorePlace,
  type DatabaseName,
  type RestoreRecord,
} from './interrupted.ts';

export { forgetRestore, isHalfRestored, undoInterruptedRestore, type DatabaseName, type RestoreRecord } from './interrupted.ts';

const logger = createLogger('database:backup');

/**
 * Where a backup's progress lines go. The app leaves this out and they go to the log, as every other app message
 * does; a tool passes its own sink, so the lines don't land in output meant to be read by something else (`apack
 * db import` writes results on stdout and everything else on stderr).
 */
export interface BackupLog {
  info(message: string): void;
  warn(message: string, detail?: Record<string, unknown>): void;
}

const defaultLog: BackupLog = {
  info: (message) => logger.info(message),
  warn: (message, detail) => logger.warn(message, detail),
};

/** A store a backup copies from and an import puts back into: the database, or the run history */
export interface BackupStore {
  readonly path: string;
  /** The store's own copy of one moment of itself into `targetDir` */
  copyTo(targetDir: string): Promise<void>;
  /** Replaces the store's contents with those of the copy at `dir`, in one unit, while it stays open */
  replaceWith(dir: string): void;
  /** Has everything that was written to the store on disk before it returns, which a commit alone doesn't wait for */
  sync(): void;
}

/** The database of `engine`: elmdb copies it as of one moment, and replaces it from a copy */
export function databaseBackupStore({ admin }: EarsEngine): BackupStore {
  return {
    path: admin.path,
    copyTo: (targetDir) => admin.backupAsync(targetDir),
    replaceWith: (dir) => admin.replaceWith(dir),
    sync: () => admin.sync(),
  };
}

/**
 * A backup's database folders, each a store of the app's: the storage format this version writes it in, and how a
 * backup's copy of it is checked — opened read-only, so one in a format this version can't read is refused, and closed
 */
const DATABASES = {
  database: { format: DATABASE_FORMAT, check: (dir: string) => readDatabase(dir, () => undefined) },
  runHistory: { format: DATABASE_FORMAT, check: checkRunHistory },
} as const satisfies Record<DatabaseName, { format: string; check: (dir: string) => void }>;

/** Opens a backup's run history, refusing a database that holds no run nodes' type: the app's own, copied there */
function checkRunHistory(dir: string): void {
  const { types } = readDatabase(dir, (ears) => ears.catalog());
  if (!types.some(({ name }) => name === 'RunNode')) throw new Error(`${dir} is a database, but not a flow run history`);
}
const isKnownDatabase = (name: string): name is DatabaseName => (DATABASE_NAMES as readonly string[]).includes(name);

/** The app's stores, by the backup folder each is copied to: the database always, the run history where there is one */
export type BackupStores = { database: BackupStore } & Partial<Record<Exclude<DatabaseName, 'database'>, BackupStore>>;

const pathExists = (target: string): Promise<boolean> =>
  fsp.access(target).then(
    () => true,
    () => false,
  );

/** The name of the pack that declares each entity type, by the type */
const packsByType = (packs: Iterable<PackManifest>): Record<string, string> =>
  Object.fromEntries(
    [...packs].flatMap(({ name, features }) =>
      Object.values(features).flatMap(({ entities = {} }) => Object.keys(entities).map((type) => [type, name])),
    ),
  );

/**
 * Copies `stores`, and the media folder at `mediaPath`, into a new folder in `targetPath`. Each store is copied by elmdb itself
 * (`copyTo`), so a backup taken while the app is running holds it as of one moment rather than whatever the files happened
 * to say as they were read. `packs` are the installed ones' manifests, which say whose data it is.
 *
 * What says that a folder is a backup, its `metadata.json`, is written last, and one that fails is taken away again, so that
 * half a backup is never taken for a whole one.
 */
export async function exportDatabase(
  stores: BackupStores,
  targetPath: string,
  {
    name,
    mediaPath,
    appVersion,
    packs = [],
    log = defaultLog,
  }: {
    name?: string;
    mediaPath: string;
    appVersion?: string;
    packs?: Iterable<PackManifest>;
    log?: BackupLog;
  },
): Promise<string> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(targetPath, name || `apack-backup-${timestamp}`);
  await fsp.mkdir(path.dirname(backupPath), { recursive: true });
  try {
    await fsp.mkdir(backupPath);
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === 'EEXIST' ? new BackupExistsError(backupPath) : error;
  }
  await using unfinished = new AsyncDisposableStack();
  unfinished.defer(() => fsp.rm(backupPath, { recursive: true, force: true }));

  const databases = DATABASE_NAMES.filter((database) => stores[database]);
  for (const database of databases) {
    await stores[database]!.copyTo(path.join(backupPath, database));
    log.info(`Backed up ${database}`);
  }
  const includesMedia = await pathExists(mediaPath);
  if (includesMedia) {
    await fsp.cp(mediaPath, path.join(backupPath, 'media'), { recursive: true });
    log.info('Backed up media assets');
  }
  await fsp.writeFile(
    path.join(backupPath, 'metadata.json'),
    `${JSON.stringify({
      timestamp: Date.now(),
      databases,
      includesMedia,
      // What wrote it, for the refusal message and for reading a backup folder by eye. Provenance only: whether a
      // backup restores is settled by opening its databases (readBackup), never by what this says.
      ...(appVersion !== undefined && { appVersion }),
      storageFormats: Object.fromEntries(databases.map((database) => [database, DATABASES[database].format])),
      // For the app that restores it without one of these packs, which can then say whose rows nothing reads there
      entityTypes: packsByType(packs),
    })}\n`,
  );

  unfinished.move();
  log.info(`Backup completed: ${backupPath}`);
  return backupPath;
}

/**
 * Puts the backup at `backupPath` in the place of what `stores` hold and of the media folder at `mediaPath`. What was there
 * stays beside it until the caller has accepted the new data, and is put back when that or anything before it fails. When the
 * process ends before either, whoever opens the data next puts it back (`undoInterruptedRestore`).
 */
export async function importDatabase(
  stores: BackupStores,
  backupPath: string,
  mediaPath: string,
  {
    skipUnknownDatabases = false,
    entityTypes = [],
    log = defaultLog,
    validate,
    accept,
    withReplacement = (replace) => replace(),
  }: {
    skipUnknownDatabases?: boolean;
    entityTypes?: Iterable<string>;
    log?: BackupLog;
    validate?: (ears: Ears) => void;
    /** Takes up the restored data, or refuses it by throwing. Until it has, the data is put back that was there before */
    accept?: (result: RestoredBackup) => Promise<void>;
    /** Runs only after the candidate validates; the app uses this to suspend and refresh settings. */
    withReplacement?: (replace: () => Promise<RestoredBackup>) => Promise<RestoredBackup>;
  } = {},
): Promise<RestoredBackup> {
  const at = restorePlace(path.dirname(stores.database.path));
  if (entryExists(at.record)) {
    throw new Error("An earlier restore failed, and your data from before it isn't back yet. Start apack again, which puts it back.");
  }
  await fsp.rm(at.folder, { recursive: true, force: true });
  await fsp.mkdir(at.previous, { recursive: true, mode: 0o700 });
  /** Whether the data is whole, as it is before the first of it is replaced, and nothing in the folder is needed for it */
  let isWhole = true;
  const end = () => {
    for (const store of Object.values(stores)) store.sync();
    endRestore(at, (message) => log.warn(message));
    isWhole = true;
  };
  try {
    await fsp.cp(backupPath, at.incoming, { recursive: true });
    let contents: BackupContents;
    try {
      contents = readBackup(at.incoming, entityTypes, validate);
    } catch (error) {
      if (error instanceof Error && error.message.includes(at.incoming)) {
        throw new Error(error.message.replaceAll(at.incoming, backupPath), { cause: error });
      }
      throw error;
    }
    const { databases, unknownDatabases, missingDatabases, unknownEntityTypes } = contents;
    if (unknownDatabases.length && !skipUnknownDatabases) throw new UnknownBackupDatabasesError(unknownDatabases);
    if (unknownDatabases.length) log.warn('Importing without the stores this apack does not have', { unknownDatabases });
    if (missingDatabases.length)
      log.warn('The backup lists stores it has no folder for: the ones here stay as they are', { missingDatabases });
    if (unknownEntityTypes.length) {
      log.warn('The backup holds entities of types no installed pack declares', {
        types: unknownEntityTypes.map(({ type, count, pack }) => `${type} (${count}${pack ? `, of "${pack}"` : ''})`),
      });
    }
    // A store the backup holds and the caller has none for is left out, as a store it doesn't know is
    const restoring = databases.flatMap((name) => {
      const store = stores[name];
      return store ? [{ name, store }] : [];
    });
    // The media is put in place as it is here, so by then it is on disk
    if (contents.hasMedia) await syncTreeMeanwhile(path.join(at.incoming, 'media'));
    return await withReplacement(async () => {
      for (const { name, store } of restoring) await store.copyTo(path.join(at.previous, name));
      const media: RestoreRecord['media'] = !contents.hasMedia ? 'kept' : entryExists(mediaPath) ? 'replaced' : 'added';
      recordRestore(at, { backup: backupPath, databases: restoring.map(({ name }) => name), media });
      isWhole = false;
      const result = { databases, missingDatabases, unknownEntityTypes };
      try {
        // Each store takes the backup's contents in one unit, open all the while: a reader sees the old or the new
        for (const { name, store } of restoring) {
          store.replaceWith(path.join(at.incoming, name));
          log.info(`Imported ${name}`);
        }
        placeMedia(at, mediaPath, media);
        if (contents.hasMedia) log.info('Restored media assets');
        await accept?.(result);
        end();
      } catch (error) {
        try {
          for (const { name, store } of restoring) store.replaceWith(path.join(at.previous, name));
          putBackMedia(at, mediaPath, media);
          end();
        } catch (undoError) {
          throw new AggregateError(
            [error, undoError],
            "Couldn't restore the backup or put your previous data back. Start apack again before you do anything else: it puts "
              + `that data back as it starts. Until then it is saved in ${at.previous}`,
          );
        }
        throw error;
      }
      log.info('Import completed');
      return result;
    });
  } finally {
    // What is left behind is deleted by the next restore or start, so it is no reason to say that this one failed
    if (isWhole) {
      await fsp
        .rm(at.folder, { recursive: true, force: true, maxRetries: 5 })
        .catch((error) => log.warn(`Couldn't delete ${at.folder}: ${errorMessage(error)}`));
    }
  }
}

/** What the folder at `backupPath` says of the backup it holds, or null when it holds none that can be restored */
export async function readBackupSummary(backupPath: string): Promise<BackupSummary | null> {
  try {
    const metadata = JSON.parse(await fsp.readFile(path.join(backupPath, 'metadata.json'), 'utf8'));
    // The databases a restore would bring back (see importDatabase)
    const databases = (metadata.databases as string[]).filter(isKnownDatabase);
    if (!databases.includes('database')) return null;
    return {
      timestamp: metadata.timestamp,
      databases,
      size: await sizeOf(backupPath),
      hasMedia: await pathExists(path.join(backupPath, 'media')),
      ...(typeof metadata.appVersion === 'string' && { appVersion: metadata.appVersion }),
    };
  } catch {
    return null;
  }
}

/** Bytes of every file in a folder and in the folders in it */
async function sizeOf(folder: string): Promise<number> {
  const entries = await fsp.readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => fsp.stat(path.join(entry.parentPath, entry.name)));
  return (await Promise.all(files)).reduce((sum, { size }) => sum + size, 0);
}

/** What a backup holds, read without changing it */
export interface BackupContents {
  timestamp?: number;
  /** The apack that made it, when it recorded one */
  appVersion?: string;
  /**
   * The storage format each of its databases was written in, when it recorded them. Provenance only: whether this
   * build can read them is settled by opening them, so a backup that opens restores whatever this says.
   */
  storageFormats?: Record<string, unknown>;
  /** The databases it restores */
  databases: DatabaseName[];
  hasMedia: boolean;
  /** Entities per type in its primary database, for the given types that have some */
  counts: Array<[string, number]>;
  /** Stores the backup holds that this apack doesn't have: importing leaves them out */
  unknownDatabases: string[];
  /** Stores its metadata lists with no folder to restore: lost since it was made. Importing leaves the app's own as they are */
  missingDatabases: DatabaseName[];
  /**
   * Entity types in its primary database that aren't among those the caller named: of a pack that ran when the backup was
   * made and doesn't here. Restoring keeps those rows, but nothing reads them until that pack is back. Empty when the
   * caller named none.
   */
  unknownEntityTypes: UnknownEntityType[];
}

/**
 * Checks the backup at `dir` restores into this app and reads what it holds: its metadata lists the primary database
 * (`database`), which is there and opens (so a backup in another storage format is refused here, not half-way through an
 * import; the refusal names the apack that made it when the backup recorded one). A listed database whose folder is missing
 * is reported as `missingDatabases`, and one this apack doesn't have as `unknownDatabases`, for the caller to decide
 * about. Throws naming what's wrong. `entityTypes` are the types to count, and any type the backup holds that isn't among them comes back as
 * `unknownEntityTypes`.
 */
export function readBackup(dir: string, entityTypes: Iterable<string> = [], validate?: (ears: Ears) => void): BackupContents {
  const metadataFile = path.join(dir, 'metadata.json');
  if (!fs.existsSync(metadataFile)) throw new Error(`${dir} isn't a backup: it has no metadata.json`);
  let metadata: { timestamp?: unknown; databases?: unknown; appVersion?: unknown; storageFormats?: unknown; entityTypes?: unknown };
  try {
    metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
  } catch (error) {
    throw new Error(`${metadataFile} can't be read: ${(error as Error).message}`);
  }
  if (!Array.isArray(metadata.databases)) throw new Error(`${metadataFile} lists no databases`);
  const appVersion = typeof metadata.appVersion === 'string' ? metadata.appVersion : undefined;
  const unknownDatabases = metadata.databases.filter((name) => !isKnownDatabase(String(name))).map(String);
  const listed = metadata.databases.filter((name) => isKnownDatabase(String(name))) as DatabaseName[];
  const missingDatabases = listed.filter((name) => !fs.existsSync(path.join(dir, name)));
  if (!listed.includes('database')) throw new Error("The backup doesn't include the database");
  const databases = listed.filter((name) => !missingDatabases.includes(name));
  if (!databases.includes('database')) throw new Error("The backup's database folder is missing");

  // Whether a backup can be restored is the files' answer, not the metadata's: a backup whose databases open is
  // restorable whatever metadata.json claims. What it recorded about its origin goes into the message, no more.
  const refusing = <T>(open: () => T): T => {
    try {
      return open();
    } catch (error) {
      const made = appVersion ? ` (backup made by apack ${appVersion})` : '';
      throw new Error(`${(error as Error).message}${made}`, { cause: error });
    }
  };
  // Every database the import would put in place, so one this version can't read is found before anything is
  // replaced, not when the store opens the new files again
  for (const name of databases) refusing(() => DATABASES[name].check(path.join(dir, name)));
  const known = new Set(entityTypes);
  const packs = isRecord(metadata.entityTypes) ? metadata.entityTypes : {};
  // What the backup holds is what is asked, so its database is read by what it holds and by nothing that is installed
  const { counts, unknownEntityTypes } = readDatabase(path.join(dir, 'database'), (ears) => {
    validate?.(ears);
    const held = ears
      .catalog()
      .types.map(({ name, count, trashed }) => ({ name, count: count + trashed }))
      .filter(({ count }) => count > 0)
      .toSorted((a, b) => a.name.localeCompare(b.name));
    return {
      counts: held.flatMap(({ name, count }) => (known.has(name) ? [[name, count] as [string, number]] : [])),
      // With no types to check against there is nothing to call unknown, so an import that doesn't ask stays quiet
      unknownEntityTypes: held
        .filter(({ name }) => known.size > 0 && !known.has(name))
        .map(({ name: type, count }): UnknownEntityType => {
          const pack = packs[type];
          return { type, count, ...(typeof pack === 'string' && { pack }) };
        }),
    };
  });
  return {
    ...(typeof metadata.timestamp === 'number' && { timestamp: metadata.timestamp }),
    ...(appVersion !== undefined && { appVersion }),
    ...(isRecord(metadata.storageFormats) && { storageFormats: metadata.storageFormats }),
    databases,
    unknownDatabases,
    missingDatabases,
    unknownEntityTypes,
    hasMedia: fs.existsSync(path.join(dir, 'media')),
    counts,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
