// What a folder is found to hold, and that a restore of it says and does the same
import { hash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import {
  databaseBackupStore,
  exportDatabase,
  importDatabase,
  inspectBackup,
  type BackupStore,
  type ReadBackupOptions,
} from '../../src/backup/index.ts';
import { openRunHistory } from '../../src/database/open.ts';
import { openWithTypes, removeTempDirs, tempDir } from '../database/fixtures.ts';

afterAll(removeTempDirs);
const log = { info: () => {}, warn: () => {} };

/** A backup of a note, the run history and a picture, which each case takes a copy of */
let whole: string;
beforeAll(async () => {
  const from = tempDir('inspect-from-');
  using notes = openWithTypes(path.join(from, 'database'), ['Note']);
  notes.ears.create('Note');
  using runs = openRunHistory(path.join(from, 'runs'));
  const mediaPath = path.join(from, 'media');
  fs.mkdirSync(path.join(mediaPath, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(mediaPath, 'notes', 'picture.png'), 'x'.repeat(5_000));
  whole = await exportDatabase(
    { database: databaseBackupStore(notes.engine), runHistory: databaseBackupStore(runs.engine) },
    tempDir('inspect-backups-'),
    { mediaPath, appVersion: '1.2.0', log },
  );
});
function wholeBackup(): string {
  const backup = path.join(tempDir('inspect-backups-'), 'weekly');
  fs.cpSync(whole, backup, { recursive: true });
  return backup;
}

/** What comes of restoring `backup` over other data: what it says it brought back and what it put in place, or why it was refused */
async function restored(backup: string, options: ReadBackupOptions & { skipUnknownDatabases?: boolean } = {}) {
  const to = tempDir('inspect-to-');
  const mediaPath = path.join(to, 'media');
  const placed: string[] = [];
  const store = (name: string): BackupStore => ({
    path: path.join(to, name),
    copyTo: async (dir) => void fs.mkdirSync(dir),
    replaceWith: () => void placed.push(name),
    sync: () => {},
  });
  try {
    const stores = { database: store('database'), runHistory: store('runHistory') };
    const { parts, missing } = await importDatabase(stores, backup, mediaPath, { ...options, log });
    if (fs.existsSync(mediaPath)) placed.push('media');
    return { parts, missing, placed };
  } catch (error) {
    expect(placed).toEqual([]);
    return { problem: errorMessage(error) };
  }
}

const at = (...parts: string[]) => path.join(...parts);
const drop = (target: string) => fs.rmSync(target, { recursive: true });
const describeAs = (backup: string, metadata: unknown) => fs.writeFileSync(at(backup, 'metadata.json'), JSON.stringify(metadata));
const describedAs = (backup: string) => JSON.parse(fs.readFileSync(at(backup, 'metadata.json'), 'utf8')) as Record<string, unknown>;

/** Every file in `folder`, by its path in it: how large it is, and a digest of what it holds */
const filesOf = (folder: string) =>
  Object.fromEntries(
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => at(entry.parentPath, entry.name))
      .map((file) => {
        const content = fs.readFileSync(file);
        return [path.relative(folder, file), { size: content.length, digest: hash('sha256', content) }] as const;
      }),
  );

it('says what a backup holds, when and by what it was made and how large it is, and leaves it as it was', async () => {
  const backup = wholeBackup();
  const before = filesOf(backup);

  expect(await inspectBackup(backup)).toEqual({
    found: {
      timestamp: expect.any(Number),
      appVersion: '1.2.0',
      parts: ['database', 'runHistory', 'media'],
      missing: [],
      unknownDatabases: [],
      size: Object.values(before).reduce((sum, file) => sum + file.size, 0),
    },
  });
  const after = filesOf(backup);
  expect(Object.keys(after)).toEqual(Object.keys(before));
  for (const file of ['metadata.json', at('database', 'data'), at('runHistory', 'data')]) expect(after[file], file).toEqual(before[file]);
});

describe('what a restore would refuse is said by the same words before it is asked for:', () => {
  const rubbish = (dir: string) => {
    drop(dir);
    fs.mkdirSync(dir);
    fs.writeFileSync(at(dir, 'data'), 'no database'.repeat(1_000));
  };

  it.each<[string, (backup: string) => ReadBackupOptions | void, RegExp]>([
    ['no folder', drop, /^There is no such folder: .*inspect-backups-/],
    ['a folder with no backup', (backup) => drop(at(backup, 'metadata.json')), /^No backup found in this folder: .*inspect-backups-/],
    [
      'a backup that says nothing legible of itself',
      (backup) => fs.writeFileSync(at(backup, 'metadata.json'), '{"databases": ['),
      /metadata\.json can't be read: /,
    ],
    ['one that says nothing', (backup) => describeAs(backup, null), /metadata\.json doesn't say what the backup holds$/],
    ['one that names no databases', (backup) => describeAs(backup, { databases: 'database' }), /doesn't say what the backup holds$/],
    [
      'one of the run history alone',
      (backup) => describeAs(backup, { databases: ['runHistory'] }),
      /^The backup doesn't include the database$/,
    ],
    ['one whose database is gone', (backup) => drop(at(backup, 'database')), /^The backup's database folder is missing$/],
    [
      'one whose database can’t be read',
      (backup) => rubbish(at(backup, 'database')),
      /^The database in this backup, which apack 1\.2\.0 made, can't be read: /,
    ],
    [
      'one whose run history can’t be read',
      (backup) => rubbish(at(backup, 'runHistory')),
      /^The run history in this backup, which apack 1\.2\.0 made, can't be read: /,
    ],
    [
      'one with other data for its run history',
      (backup) => {
        drop(at(backup, 'runHistory'));
        fs.cpSync(at(backup, 'database'), at(backup, 'runHistory'), { recursive: true });
      },
      /is a database, but not a flow run history/,
    ],
    [
      'one with a file for its media',
      (backup) => {
        drop(at(backup, 'media'));
        fs.writeFileSync(at(backup, 'media'), 'a file');
      },
      /^The backup's media isn't a folder$/,
    ],
    [
      'one with a link for its media',
      (backup) => {
        fs.renameSync(at(backup, 'media'), at(backup, 'elsewhere'));
        fs.symlinkSync(at(backup, 'elsewhere'), at(backup, 'media'), 'junction');
      },
      /^The backup's media isn't a folder$/,
    ],
    [
      'one whose settings the packs refuse',
      () => ({
        validate: () => {
          throw new Error('general.language is no language');
        },
      }),
      /^general\.language is no language$/,
    ],
  ])('%s', async (_what, damage, problem) => {
    const backup = wholeBackup();
    const options = damage(backup) ?? {};
    const said = await inspectBackup(backup, options);
    expect(said).toEqual({ problem: expect.stringMatching(problem) });
    expect(await restored(backup, options)).toEqual(said);
  });
});

describe('what a restore would bring back is said before it is asked for:', () => {
  it.each<[string, (backup: string) => void, { parts: string[]; missing: string[]; unknownDatabases?: string[] }]>([
    ['all of it', () => {}, { parts: ['database', 'runHistory', 'media'], missing: [] }],
    [
      'the rest, of one that lost its run history',
      (backup) => drop(at(backup, 'runHistory')),
      { parts: ['database', 'media'], missing: ['runHistory'] },
    ],
    [
      'the rest, of one that lost its media',
      (backup) => drop(at(backup, 'media')),
      { parts: ['database', 'runHistory'], missing: ['media'] },
    ],
    [
      'the data alone, of one that never had more',
      (backup) => {
        drop(at(backup, 'media'));
        drop(at(backup, 'runHistory'));
        describeAs(backup, { databases: ['database'], includesMedia: false });
      },
      { parts: ['database'], missing: [] },
    ],
    [
      'the media that is there, whatever is said of it, and no folder that isn’t listed',
      (backup) => describeAs(backup, { databases: ['database'], includesMedia: false }),
      { parts: ['database', 'media'], missing: [] },
    ],
    [
      'the rest, of one that has a store this apack hasn’t',
      (backup) => {
        fs.mkdirSync(at(backup, 'searchIndex'));
        describeAs(backup, { ...describedAs(backup), databases: ['database', 'runHistory', 'searchIndex'] });
      },
      { parts: ['database', 'runHistory', 'media'], missing: [], unknownDatabases: ['searchIndex'] },
    ],
  ])('%s', async (_what, change, { parts, missing, unknownDatabases = [] }) => {
    const backup = wholeBackup();
    change(backup);
    expect(await inspectBackup(backup)).toMatchObject({ found: { parts, missing, unknownDatabases } });
    expect(await restored(backup, { skipUnknownDatabases: unknownDatabases.length > 0 })).toEqual({
      parts,
      missing,
      placed: parts,
    });
  });
});
