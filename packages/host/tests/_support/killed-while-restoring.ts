// A process that restores a backup into a data dir, or puts back what another left half restored, and is killed right after
// the step it is told, by its number or its name: a call that changes files, or one that changes a database. Told none, it
// prints the steps it took.
// It ends itself, so none is left when whoever started it has gone.
//
//   killed-while-restoring.ts <restore|refuse|undo> <data dir> <backup> [<step>]
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import * as path from 'node:path';
import { importDatabase, undoInterruptedRestore, type BackupStore } from '../../src/backup/index.ts';
import { openStores, quiet } from './restored-data.ts';

const [what, dataDir, backup, killedAfter] = process.argv.slice(2) as [string, string, string, string?];

const steps: string[] = [];
function step(name: string): void {
  steps.push(name);
  if (killedAfter === name || Number(killedAfter) === steps.length) process.kill(process.pid, 'SIGKILL');
}
const named = (...files: unknown[]) => files.map((file) => path.relative(dataDir, String(file)).replaceAll(path.sep, '/')).join(' to ');

/** Deletes one file of a folder that is about to be deleted, as a deletion that is cut short leaves it */
function deleteSome(folder: string): void {
  const files = fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, withFileTypes: true }) : [];
  const file = files.find((entry) => entry.isFile());
  if (!file) return;
  unlinkSync(path.join(file.parentPath, file.name));
  step(`delete some of ${named(folder)}`);
}

const { unlinkSync, renameSync, linkSync, rmSync } = fs;
const { cp, rm } = fs.promises;
Object.assign(fs, {
  renameSync(from: string, to: string) {
    renameSync(from, to);
    step(`move ${named(from, to)}`);
  },
  linkSync(from: string, to: string) {
    linkSync(from, to);
    step(`write ${named(to)}`);
  },
  rmSync(file: string, options?: fs.RmOptions) {
    if (options?.recursive) deleteSome(file);
    rmSync(file, options);
    step(`delete ${named(file)}`);
  },
});
Object.assign(fs.promises, {
  async cp(from: string, to: string, options?: fs.CopyOptions) {
    await cp(from, to, options);
    step(`copy to ${named(to)}`);
  },
  async rm(file: string, options?: fs.RmOptions) {
    if (options?.recursive) deleteSome(file);
    await rm(file, options);
    step(`delete ${named(file)}`);
  },
});
syncBuiltinESMExports();

const stepping = (store: BackupStore): BackupStore => ({
  path: store.path,
  async copyTo(dir) {
    await store.copyTo(dir);
    step(`copy to ${named(dir)}`);
  },
  replaceWith(dir) {
    store.replaceWith(dir);
    step(`replace ${named(store.path)} with ${named(dir)}`);
  },
  sync: () => store.sync(),
});

if (what === 'undo') undoInterruptedRestore(dataDir, () => {});
else {
  const { stores, notes, media } = openStores(dataDir);
  const { database, runHistory } = stores;
  await importDatabase({ database: stepping(database), runHistory: stepping(runHistory!) }, backup, media, {
    log: quiet,
    // What the app does with the data that a backup brought: it writes to it
    accept: async () => {
      notes.create('Note', { title: 'accepted' });
      step('accept');
      if (what === 'refuse') throw new Error('refused');
    },
  }).catch((error: Error) => {
    if (error.message !== 'refused') throw error;
  });
}
console.log(JSON.stringify(steps));
process.exit();
