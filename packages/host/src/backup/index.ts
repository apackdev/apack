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
  type BackupInspection,
  type BackupPart,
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
 * A backup's database folders, each a store of the app's: what a person is told it is, the storage format this version
 * writes it in, and how a backup's copy of it is checked — opened read-only, so one in a format this version can't read is
 * refused, and closed
 */
const DATABASES = {
  database: { words: 'database', format: DATABASE_FORMAT, check: (dir: string) => readDatabase(dir, () => undefined) },
  runHistory: { words: 'run history', format: DATABASE_FORMAT, check: checkRunHistory },
} as const satisfies Record<DatabaseName, { words: string; format: string; check: (dir: string) => void }>;

/** What a backup is made of, each in a folder of this name */
const BACKUP_PARTS = [...DATABASE_NAMES, 'media'] as const satisfies readonly BackupPart[];

/** Opens a backup's run history, refusing a database that holds no run nodes' type: the app's own, copied there */
function checkRunHistory(dir: string): void {
  const { types } = readDatabase(dir, (ears) => ears.catalog());
  if (!types.some(({ name }) => name === 'RunNode')) throw new Error(`${dir} is a database, but not a flow run history`);
}

/** The app's stores, by the backup folder each is copied to: the database always, the run history where there is one */
export type BackupStores = { database: BackupStore } & Partial<Record<Exclude<DatabaseName, 'database'>, BackupStore>>;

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
  const includesMedia = fs.existsSync(mediaPath);
  if (includesMedia) {
    // The folder itself where a link stands for it, which would be copied as a link
    await fsp.cp(await fsp.realpath(mediaPath), path.join(backupPath, 'media'), { recursive: true });
    log.info('Backed up media assets');
  }
  await fsp.writeFile(
    metadataOf(backupPath),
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
    if (!fs.existsSync(metadataOf(backupPath))) throw noBackupIn(backupPath);
    // Of a folder that is a link, what it leads to: a copy of the link would have the media taken out of the backup itself
    await fsp.cp(await fsp.realpath(backupPath), at.incoming, { recursive: true });
    let contents: BackupContents;
    try {
      contents = readBackup(at.incoming, { entityTypes, validate });
    } catch (error) {
      if (error instanceof Error && error.message.includes(at.incoming)) {
        throw new Error(error.message.replaceAll(at.incoming, backupPath), { cause: error });
      }
      throw error;
    }
    const { parts, missing, unknownDatabases, unknownEntityTypes } = contents;
    const hasMedia = parts.includes('media');
    if (unknownDatabases.length && !skipUnknownDatabases) throw new UnknownBackupDatabasesError(unknownDatabases);
    if (unknownDatabases.length) log.warn('Importing without the stores this apack does not have', { unknownDatabases });
    if (missing.length) log.warn('The backup has lost some of what it was made with: what is here of that stays as it is', { missing });
    if (unknownEntityTypes.length) {
      log.warn('The backup holds entities of types no installed pack declares', {
        types: unknownEntityTypes.map(({ type, count, pack }) => `${type} (${count}${pack ? `, of "${pack}"` : ''})`),
      });
    }
    // A store the backup holds and the caller has none for is left out, as a store it doesn't know is
    const restoring = DATABASE_NAMES.flatMap((name) => {
      const store = parts.includes(name) ? stores[name] : undefined;
      return store ? [{ name, store }] : [];
    });
    // The media is put in place as it is here, so by then it is on disk
    if (hasMedia) await syncTreeMeanwhile(path.join(at.incoming, 'media'));
    return await withReplacement(async () => {
      for (const { name, store } of restoring) await store.copyTo(path.join(at.previous, name));
      const media: RestoreRecord['media'] = !hasMedia ? 'kept' : entryExists(mediaPath) ? 'replaced' : 'added';
      recordRestore(at, { backup: backupPath, databases: restoring.map(({ name }) => name), media });
      isWhole = false;
      const result = { parts, missing, unknownEntityTypes };
      try {
        // Each store takes the backup's contents in one unit, open all the while: a reader sees the old or the new
        for (const { name, store } of restoring) {
          store.replaceWith(path.join(at.incoming, name));
          log.info(`Imported ${name}`);
        }
        placeMedia(at, mediaPath, media);
        if (hasMedia) log.info('Restored media assets');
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

/**
 * What is in `folder`, for a person who thinks of restoring it. The backup is opened where it is, by the same `readBackup` that
 * a restore asks of its copy, so nobody is offered one that a restore then refuses, and hears why of one it would refuse
 */
export async function inspectBackup(folder: string, options?: ReadBackupOptions): Promise<BackupInspection> {
  try {
    const { timestamp, appVersion, parts, missing, unknownDatabases } = readBackup(folder, options);
    const found: BackupSummary = { timestamp, appVersion, parts, missing, unknownDatabases, size: await sizeOf(folder) };
    return { found };
  } catch (error) {
    return { problem: errorMessage(error) };
  }
}

/** Bytes of every file in a folder and in the folders in it */
async function sizeOf(folder: string): Promise<number> {
  const entries = await fsp.readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => fsp.stat(path.join(entry.parentPath, entry.name)));
  return (await Promise.all(files)).reduce((sum, { size }) => sum + size, 0);
}

/** What a backup holds, read without changing it */
export interface BackupContents extends Omit<BackupSummary, 'size'> {
  /**
   * The storage format each of its databases was written in, when it recorded them. Provenance only: whether this
   * build can read them is settled by opening them, so a backup that opens restores whatever this says.
   */
  storageFormats?: Record<string, unknown>;
  /** Entities per type in its database, for the given types that have some */
  counts: Array<[string, number]>;
  /**
   * Entity types in its database that aren't among those the caller named: of a pack that ran when the backup was
   * made and doesn't here. Restoring keeps those rows, but nothing reads them until that pack is back. Empty when the
   * caller named none.
   */
  unknownEntityTypes: UnknownEntityType[];
}

export interface ReadBackupOptions {
  /** The types to count. Any other that the backup holds is one of `unknownEntityTypes` */
  entityTypes?: Iterable<string>;
  /** Refuses the backup's data by throwing: the settings in it, which the packs here have to take */
  validate?: (ears: Ears) => void;
}

/**
 * The one answer to what the folder `dir` holds and whether that can be restored, which the preview, the restore, `apack db
 * import` and `apack db backup verify` all go by. Throws saying what is wrong when it can't.
 *
 * A backup is a folder with a `metadata.json` that lists its databases, `database` among them. What it is made of is what is
 * there: each part (`BACKUP_PARTS`) that has a folder. All of it has to be readable, the parts that could be left out as well,
 * since a restore would replace something with it: each database opens, and the media is a folder. What `metadata.json` lists
 * and isn't there is `missing`, and a database that this apack doesn't have is one of `unknownDatabases`. Whether to go on
 * without those is the caller's to decide.
 */
export function readBackup(dir: string, { entityTypes = [], validate }: ReadBackupOptions = {}): BackupContents {
  const metadataFile = metadataOf(dir);
  if (!fs.existsSync(metadataFile)) throw noBackupIn(dir);
  let metadata: unknown;
  try {
    metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
  } catch (error) {
    throw new Error(`${metadataFile} can't be read: ${errorMessage(error)}`, { cause: error });
  }
  if (!isRecord(metadata) || !Array.isArray(metadata.databases)) throw new Error(`${metadataFile} doesn't say what the backup holds`);
  const listed = new Set([...metadata.databases.map(String), ...(metadata.includesMedia === true ? ['media'] : [])]);
  if (!listed.has('database')) throw new Error("The backup doesn't include the database");

  const isThere = (part: BackupPart) => entryExists(path.join(dir, part));
  // The media is there or it isn't, whatever is said of it. Another folder than those listed is none of the backup's
  const parts = BACKUP_PARTS.filter((part) => (part === 'media' || listed.has(part)) && isThere(part));
  if (!parts.includes('database')) throw new Error("The backup's database folder is missing");
  // A link would be put in place of the app's own media, which from then on would be whatever it leads to
  if (parts.includes('media') && !fs.lstatSync(path.join(dir, 'media')).isDirectory()) throw new Error("The backup's media isn't a folder");

  const appVersion = typeof metadata.appVersion === 'string' ? metadata.appVersion : undefined;
  // Whether a backup can be restored is the files' answer, not the metadata's: a backup whose databases open is
  // restorable whatever metadata.json claims. What it recorded about its origin goes into the message, no more.
  const made = appVersion ? `, which apack ${appVersion} made,` : '';
  // Every database the import would put in place, so one this version can't read is found before anything is
  // replaced, not when the store opens the new files again
  for (const name of DATABASE_NAMES) {
    if (!parts.includes(name)) continue;
    const { words, check } = DATABASES[name];
    try {
      check(path.join(dir, name));
    } catch (error) {
      throw new Error(`The ${words} in this backup${made} can't be read: ${errorMessage(error)}`, { cause: error });
    }
  }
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
    parts,
    missing: BACKUP_PARTS.filter((part) => listed.has(part) && !isThere(part)),
    unknownDatabases: [...listed].filter((name) => !(BACKUP_PARTS as readonly string[]).includes(name)),
    unknownEntityTypes,
    counts,
  };
}

/** What says that a folder is a backup */
const metadataOf = (dir: string) => path.join(dir, 'metadata.json');
const noBackupIn = (dir: string) =>
  new Error(fs.existsSync(dir) ? `No backup found in this folder: ${dir}` : `There is no such folder: ${dir}`);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
