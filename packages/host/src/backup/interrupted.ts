// A restore replaces the databases and the media one after the other, and any end of the process between two of them (a
// crash, a kill, a power cut) leaves some of the data the backup's and some of it what was there. So it works in one folder
// beside the databases, `restore/`, and writes down there what it is about to replace before it replaces the first of it:
//
//   incoming/     the copy of the backup, which is what is put in place
//   previous/     what was there: a copy of each database it replaces, and the media folder itself, once that is moved
//   record.json   what is being replaced (`RestoreRecord`)
//
// While the record is there, the data counts as half replaced. Its removal is the moment the restore counts, or is undone.
// Whoever opens the data to write puts back what was there first (`undoInterruptedRestore`), which may be cut short as well
// and is then done again. It is undone and never finished, since accepting a backup takes the packs' code (migrations), and
// nobody was told yet that it went through.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { _appDataPaths, _appDirOf } from '@apackdev/sdk/utils';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { entryExists, publishFile, removeFileDurably, renameRetrying, syncDirectory } from '../durable-file.ts';

/** The databases of the app, by the name each has in a backup, which is that of its place in a data dir too */
export const DATABASE_NAMES = ['database', 'runHistory'] as const;
export type DatabaseName = (typeof DATABASE_NAMES)[number];

/** `kept` for a backup that has none. What is `added` had nothing before it, so undoing that deletes it */
const MEDIA_CHANGES = ['kept', 'replaced', 'added'] as const;

/** What a restore is about to replace, as it writes it down before the first of it */
export interface RestoreRecord {
  /** The folder of the backup, for whoever is told of it */
  backup: string;
  databases: DatabaseName[];
  media: (typeof MEDIA_CHANGES)[number];
}

/** Where a restore into the app's folder `appDir` works */
export interface RestorePlace {
  readonly appDir: string;
  readonly folder: string;
  readonly incoming: string;
  readonly previous: string;
  readonly record: string;
}

export function restorePlace(appDir: string): RestorePlace {
  const folder = path.join(appDir, 'restore');
  return {
    appDir,
    folder,
    incoming: path.join(folder, 'incoming'),
    previous: path.join(folder, 'previous'),
    record: path.join(folder, 'record.json'),
  };
}

/** Writes down what is about to be replaced, or throws and leaves no record. The copies in `previous` are on disk by then */
export function recordRestore(at: RestorePlace, record: RestoreRecord): void {
  syncDirectory(at.previous);
  syncDirectory(at.appDir);
  try {
    publishFile(at.record, `${JSON.stringify(record)}\n`, { durable: true, exclusive: true });
  } catch (error) {
    // It can be in place and not surely on disk. The next start would undo what the person has done since, by a restore that
    // never began
    fs.rmSync(at.record, { force: true });
    throw error;
  }
}

/** Puts the backup's media in place, and what was there aside */
export function placeMedia(at: RestorePlace, media: string, change: RestoreRecord['media']): void {
  if (change === 'kept') return;
  if (change === 'replaced') renameRetrying(media, path.join(at.previous, 'media'));
  renameRetrying(path.join(at.incoming, 'media'), media);
}

/** Puts the media back that was there before, however far `placeMedia` or this came */
export function putBackMedia(at: RestorePlace, media: string, change: RestoreRecord['media']): void {
  if (change === 'replaced') moveBack(path.join(at.previous, 'media'), media);
  if (change === 'added') fs.rmSync(media, { recursive: true, force: true, maxRetries: 5 });
}

/** Moves `kept` back to `place`, over what is there. It is what was there while it is aside, and once it isn't, it is back */
function moveBack(kept: string, place: string): void {
  if (!entryExists(kept)) {
    if (entryExists(place)) return;
    throw new Error(`Neither ${place} nor ${kept} is there`);
  }
  fs.rmSync(place, { recursive: true, force: true, maxRetries: 5 });
  renameRetrying(kept, place);
}

/**
 * Forgets what was being replaced: the data as it is now is what counts from here on, so all of it is on disk by then.
 * Throws when the record is still there, which has the next start undo the restore.
 */
export function endRestore(at: RestorePlace, warn: (message: string) => void): void {
  for (const dir of [at.appDir, at.previous]) if (entryExists(dir)) syncDirectory(dir);
  try {
    removeFileDurably(at.record);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'NOT_DURABLE') throw error;
    warn(`The restore of a backup is over, but a power loss could have the next start undo it: ${errorMessage(error)}`);
  }
}

/** Whether a restore is replacing the data in `userDataDir`, or was cut short as it did */
export const isHalfRestored = (userDataDir: string): boolean => entryExists(restorePlace(_appDirOf(userDataDir)).record);

/** The way out for a person whose data can't be put back. It keeps what is there of it, which nothing here deletes unasked */
const goOnWithout = ({ folder }: RestorePlace) => `To go on with the data as it is, move ${folder} somewhere else.`;

function readRecord(at: RestorePlace): RestoreRecord | undefined {
  const file = at.record;
  if (!entryExists(file)) return undefined;
  try {
    const { backup, databases, media } = JSON.parse(fs.readFileSync(file, 'utf8')) as RestoreRecord;
    if (typeof backup !== 'string' || !MEDIA_CHANGES.includes(media)) throw new Error('it is not the record of a restore');
    if (!databases.every((name) => DATABASE_NAMES.includes(name))) throw new Error(`it names other databases: ${databases}`);
    return { backup, databases, media };
  } catch (error) {
    throw new Error(
      `Restoring a backup was cut short, and ${file}, which says how to put your data back, can't be read: ${errorMessage(error)}. `
        + `What was replaced of it is in ${at.previous}. ${goOnWithout(at)}`,
      { cause: error },
    );
  }
}

/**
 * Puts back the data in `userDataDir` as it was before a restore that was cut short, says so, and answers what that was, or
 * nothing when there is none. Throws while it can't, since the data would be opened half the backup's. The next one goes on.
 *
 * For whoever is about to open the data to write, and has it for itself: the app as it starts, or a tool that holds
 * `db-write.lock` while no app runs. The databases aren't open, so each folder is put back whole, whatever state the one in
 * its place is in.
 */
export function undoInterruptedRestore(userDataDir: string, warn: (message: string) => void): RestoreRecord | undefined {
  const at = restorePlace(_appDirOf(userDataDir));
  const paths = _appDataPaths(userDataDir);
  const record = readRecord(at);
  if (record) {
    try {
      for (const name of record.databases) moveBack(path.join(at.previous, name), paths[name]);
      putBackMedia(at, paths.media, record.media);
      endRestore(at, warn);
      warn(`Restoring the backup ${record.backup} was cut short: the data from before it was put back`);
    } catch (error) {
      throw new Error(
        `Restoring the backup ${record.backup} was cut short, and your data from before couldn't be put back: ${errorMessage(error)}. `
          + `Start apack again to have it try once more. What isn't back yet is in ${at.previous}. ${goOnWithout(at)}`,
        { cause: error },
      );
    }
  }
  // And what is left of one that hadn't begun to replace anything, or was over
  try {
    fs.rmSync(at.folder, { recursive: true, force: true, maxRetries: 5 });
  } catch (error) {
    warn(`Couldn't delete ${at.folder}, which nothing needs any more: ${errorMessage(error)}`);
  }
  return record;
}

/** Deletes what a restore kept of the data from before it, for a reset, which leaves nothing to put back */
export function forgetRestore(appDir: string): void {
  const at = restorePlace(appDir);
  // The record first: the copies without it are litter, and it without them has the next start find nothing to put back
  if (entryExists(at.record)) removeFileDurably(at.record);
  fs.rmSync(at.folder, { recursive: true, force: true, maxRetries: 5 });
}
