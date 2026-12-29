// The app's data for the specs of a restore: a note, a run and pictures, which say whether they are what was there before or
// what the backup brought, and all of what is in a data dir, read from its files
import * as fs from 'node:fs';
import * as path from 'node:path';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { databaseBackupStore, exportDatabase, type BackupStores } from '../../src/backup/index.ts';
import { openRunHistory, readDatabase } from '../../src/database/open.ts';
import { createRunHistory } from '../../src/services/run-history.ts';
import { openNotes } from './notes-database.ts';

export const quiet = { info: () => {}, warn: () => {} };

/** The databases of a data dir, open, as a restore is given them */
export function openStores(userDataDir: string) {
  const paths = _appDataPaths(userDataDir);
  const notes = openNotes(paths.database);
  const runs = openRunHistory(paths.runHistory);
  const stores: BackupStores = { database: databaseBackupStore(notes.engine), runHistory: databaseBackupStore(runs.engine) };
  const close = () => {
    notes.close();
    runs.close();
  };
  return { notes: notes.ears, runs: runs.ears, stores, media: paths.media, close, [Symbol.dispose]: close };
}

/** Has `userDataDir` hold data that says it is `whose`, with pictures unless it has none */
export function writeData(userDataDir: string, whose: string, { media = true } = {}): void {
  using data = openStores(userDataDir);
  data.notes.create('Note', { title: whose });
  createRunHistory(data.runs).start({ kind: 'flow', label: whose, flowId: 'Flow-a' });
  if (!media) return;
  for (const picture of [`${whose}.png`, 'Note-a/shown.png', 'Note-b/shown.png']) {
    const file = path.join(data.media, picture);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, whose);
  }
}

/** A backup of `userDataDir` with its run history, in a new folder in `folder` */
export async function backUp(userDataDir: string, folder: string): Promise<string> {
  using data = openStores(userDataDir);
  return await exportDatabase(data.stores, folder, { name: 'backup', mediaPath: data.media, log: quiet });
}

/** What a data dir holds: the titles of its notes, the labels of its runs, and each picture with what is in it */
export function dataIn(userDataDir: string): { notes: string[]; runs: string[]; media: Record<string, string> } {
  const { database, runHistory, media } = _appDataPaths(userDataDir);
  const pictures = fs.existsSync(media) ? fs.readdirSync(media, { recursive: true, withFileTypes: true }) : [];
  const said = (dir: string, type: string, field: string) =>
    readDatabase(dir, (ears) =>
      ears.query
        .of(type)
        .ids()
        .map((id) => ears.getField(id, field) as string),
    ).sort();
  return {
    notes: said(database, 'Note', 'title'),
    runs: said(runHistory, 'RunNode', 'label'),
    media: Object.fromEntries(
      pictures
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .map((file) => [path.relative(media, file).replaceAll(path.sep, '/'), fs.readFileSync(file, 'utf8')] as const)
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  };
}
