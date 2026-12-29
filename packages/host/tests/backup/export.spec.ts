// What a backup is made of, over stores that copy a file each: how a store copies itself is elmdb's
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { BackupExistsError } from '@apackdev/sdk/services';
import { exportDatabase, readBackupSummary, type BackupStore } from '../../src/backup/index.ts';
import { testPack } from '@apackdev/host/testing';
import { entity, text } from '@apackdev/sdk/define';
import { removeTempDirs, tempDir } from '../database/fixtures.ts';

afterEach(removeTempDirs);
const log = { info: () => {}, warn: () => {} };

/** A store holding `contents`, or one whose disk is full */
const store = (contents: string | Error): BackupStore => ({
  path: '',
  copyTo: async (dir) => {
    fs.mkdirSync(dir);
    if (contents instanceof Error) throw contents;
    fs.writeFileSync(path.join(dir, 'data.mdb'), contents);
  },
  replaceWith: () => {},
  sync: () => {},
});
const held = (backup: string, database: string) => fs.readFileSync(path.join(backup, database, 'data.mdb'), 'utf8');

it('copies the stores it is given and the media, and says what it holds and how large it is', async () => {
  const media = tempDir('backup-media-');
  fs.mkdirSync(path.join(media, 'notes'));
  fs.writeFileSync(path.join(media, 'notes', 'picture.png'), 'x'.repeat(5_000));
  const folder = path.join(tempDir('backups-'), 'not', 'there yet');

  const backup = await exportDatabase({ database: store('d'.repeat(20_000)), runHistory: store('the runs') }, folder, {
    name: 'before the move',
    mediaPath: media,
    appVersion: '1.2.0',
    log,
  });
  expect(backup).toBe(path.join(folder, 'before the move'));
  expect(held(backup, 'runHistory')).toBe('the runs');
  expect(fs.readdirSync(path.join(backup, 'media', 'notes'))).toEqual(['picture.png']);

  const summary = await readBackupSummary(backup);
  expect(summary).toEqual({
    timestamp: expect.any(Number),
    databases: ['database', 'runHistory'],
    size: expect.any(Number),
    hasMedia: true,
    appVersion: '1.2.0',
  });
  const metadata = fs.statSync(path.join(backup, 'metadata.json')).size;
  expect(summary!.size, 'every file in it, those of the folders in it too').toBe(20_000 + 'the runs'.length + 5_000 + metadata);
});

it('says whose each entity type is, of the packs that are installed', async () => {
  const titled = entity({ title: text() });
  const folder = tempDir('backups-');
  const backup = await exportDatabase({ database: store('data') }, folder, {
    mediaPath: path.join(folder, 'no media'),
    log,
    packs: [
      testPack({ id: 'recipes', name: 'Recipes', features: { pantry: { entities: { Recipe: titled, Ingredient: titled } } } }).manifest,
      testPack({ id: 'clock' }).manifest,
    ],
  });
  expect(JSON.parse(fs.readFileSync(path.join(backup, 'metadata.json'), 'utf8')).entityTypes).toEqual({
    Recipe: 'Recipes',
    Ingredient: 'Recipes',
  });
});

it('makes a folder called by the time when it is given no name, of one store and no media', async () => {
  const folder = tempDir('backups-');
  const backup = await exportDatabase({ database: store('data') }, folder, { mediaPath: path.join(folder, 'no media'), log });
  expect(path.basename(backup)).toMatch(/^apack-backup-\d{4}-\d\d-\d\dT/);
  expect(fs.readdirSync(backup).sort()).toEqual(['database', 'metadata.json']);
  expect(await readBackupSummary(backup)).toMatchObject({ databases: ['database'], hasMedia: false });
});

it('is no backup to anyone until it is whole', async () => {
  const seen: unknown[] = [];
  const watched: BackupStore = {
    ...store('data'),
    copyTo: async (dir) => {
      await store('data').copyTo(dir);
      seen.push(await readBackupSummary(path.dirname(dir)));
    },
  };
  const folder = tempDir('backups-');
  const backup = await exportDatabase({ database: watched }, folder, { mediaPath: path.join(folder, 'no media'), log });
  expect(seen).toEqual([null]);
  expect(await readBackupSummary(backup)).not.toBeNull();
});

it('leaves an earlier backup of the same name as it is', async () => {
  const folder = tempDir('backups-');
  const options = { name: 'weekly', mediaPath: path.join(folder, 'no media'), log };
  const first = await exportDatabase({ database: store('the first'), runHistory: store('the runs') }, folder, options);

  await expect(exportDatabase({ database: store('the second') }, folder, options)).rejects.toThrow(BackupExistsError);
  expect(held(first, 'database')).toBe('the first');
  expect(await readBackupSummary(first)).toMatchObject({ databases: ['database', 'runHistory'] });
});

it('takes away what it had copied when it fails, and nothing beside it', async () => {
  const folder = tempDir('backups-');
  fs.writeFileSync(path.join(folder, 'mine.txt'), 'mine');
  const before = fs.readdirSync(folder);
  const full = new Error('no space left on the device');
  await expect(
    exportDatabase({ database: store('data'), runHistory: store(full) }, folder, { mediaPath: path.join(folder, 'no media'), log }),
  ).rejects.toBe(full);
  expect(fs.readdirSync(folder)).toEqual(before);
});

it('reads no backup where there is none that could be restored', async () => {
  const folder = tempDir('backups-');
  expect(await readBackupSummary(path.join(folder, 'nowhere'))).toBeNull();
  expect(await readBackupSummary(folder)).toBeNull();
  for (const written of ['not JSON', '{}', '{"databases":["runHistory"]}', '{"databases":["other"]}']) {
    fs.writeFileSync(path.join(folder, 'metadata.json'), written);
    expect(await readBackupSummary(folder), written).toBeNull();
  }
});
