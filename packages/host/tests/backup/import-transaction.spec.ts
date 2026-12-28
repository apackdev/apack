import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { Ears } from '@apackdev/sdk/ears';
import { importDatabase, type BackupStore } from '../../src/backup/index.ts';
import { recordRestore, restorePlace } from '../../src/backup/interrupted.ts';

// The order of a rollback, over stores whose files are text: each backup reads as an empty database. import.spec covers real ones
vi.mock('node:fs', async (importOriginal) => ({ ...(await importOriginal<typeof import('node:fs')>()) }));
vi.mock('../../src/database/open.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/database/open.ts')>()),
  readDatabase: <T>(_dir: string, read: (ears: Pick<Ears, 'catalog' | 'getField'>) => T): T =>
    read({ catalog: () => ({ types: [], relations: [] }), getField: () => undefined }),
}));

const roots: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});
const log = { info: () => {}, warn: () => {} };
const writeFile = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-import-transaction-'));
  roots.push(root);
  const primary = path.join(root, 'database');
  const backup = path.join(root, 'backup');
  const media = path.join(root, 'media');
  writeFile(path.join(primary, 'data'), 'incumbent');
  writeFile(path.join(backup, 'database', 'data'), 'candidate');
  writeFile(path.join(backup, 'media', 'asset'), 'candidate media');
  writeFile(path.join(backup, 'metadata.json'), JSON.stringify({ databases: ['database'] }));
  const store = {
    path: primary,
    copyTo: (dest: string) => fsp.cp(primary, dest, { recursive: true }),
    replaceWith: (dir: string) => fs.cpSync(path.join(dir, 'data'), path.join(primary, 'data'), { recursive: true }),
    sync: () => {},
  } satisfies BackupStore;
  return { root, primary, backup, media, store };
}

/** Has `then` run once the restore is over, as the app tells its features that the data was replaced */
const after =
  (then: () => void) =>
  async <T>(replace: () => Promise<T>): Promise<T> => {
    try {
      return await replace();
    } finally {
      then();
    }
  };

it('keeps what was there until the new data is accepted, and has it back before anything is told of it', async () => {
  const { root, primary, backup, media, store } = fixture();
  const read = () => fs.readFileSync(path.join(primary, 'data'), 'utf8');
  const told = vi.fn(() => {
    expect(read()).toBe('incumbent');
  });
  await expect(
    importDatabase({ database: store }, backup, media, {
      log,
      withReplacement: after(told),
      accept: async () => {
        expect(read()).toBe('candidate');
        expect(fs.readFileSync(path.join(root, 'restore/previous/database/data'), 'utf8')).toBe('incumbent');
        throw new Error('hydration refused');
      },
    }),
  ).rejects.toThrow('hydration refused');
  expect(told).toHaveBeenCalledOnce();
  expect(read()).toBe('incumbent');
  expect(fs.existsSync(media)).toBe(false);
  expect(fs.readdirSync(root)).not.toContain('restore');
});

it('says both failures when the previous data can’t be put back either, and leaves that to the next start', async () => {
  const { root, backup, media, store } = fixture();
  let replacements = 0;
  const failing: BackupStore = {
    ...store,
    replaceWith(dir) {
      if (++replacements === 2) throw new Error('disk gone');
      store.replaceWith(dir);
    },
  };
  let failure: unknown;
  try {
    await importDatabase({ database: failing }, backup, media, {
      log,
      accept: async () => {
        throw new Error('candidate hydration');
      },
    });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AggregateError);
  const aggregate = failure as AggregateError;
  expect(aggregate.errors.map((error) => error.message)).toEqual(['candidate hydration', 'disk gone']);
  const recovery = aggregate.message.split('saved in ')[1];
  expect(recovery).toBe(path.join(root, 'restore/previous'));
  expect(fs.readFileSync(path.join(recovery, 'database/data'), 'utf8')).toBe('incumbent');
  expect(fs.readdirSync(path.join(root, 'restore'))).toContain('record.json');
});

it('rolls back a replacement that committed before reporting failed sync', async () => {
  const { root, primary, backup, media, store } = fixture();
  const read = () => fs.readFileSync(path.join(primary, 'data'), 'utf8');
  const failure = Object.assign(new Error('replacement committed but sync failed'), { code: 'NOT_DURABLE' });
  let replacements = 0;
  const committedError: BackupStore = {
    ...store,
    replaceWith(dir) {
      store.replaceWith(dir);
      if (++replacements === 1) {
        expect(read()).toBe('candidate');
        throw failure;
      }
    },
  };
  await expect(importDatabase({ database: committedError }, backup, media, { log })).rejects.toBe(failure);
  expect(replacements).toBe(2);
  expect(read()).toBe('incumbent');
  expect(fs.readdirSync(root)).not.toContain('restore');
});

it('has each store on disk before it forgets what was there', async () => {
  const { root, backup, media, store } = fixture();
  const hasRecord = () => fs.existsSync(path.join(root, 'restore/record.json'));
  const steps: Array<[string, boolean]> = [];
  const watched: BackupStore = {
    ...store,
    replaceWith(dir) {
      store.replaceWith(dir);
      steps.push(['replaced', hasRecord()]);
    },
    sync: () => void steps.push(['on disk', hasRecord()]),
  };
  const accept = async () => void steps.push(['accepted', hasRecord()]);

  await importDatabase({ database: watched }, backup, media, { log, accept });
  expect(steps).toEqual([
    ['replaced', true],
    ['accepted', true],
    ['on disk', true],
  ]);
  expect(hasRecord()).toBe(false);
});

it('leaves no record of a restore that never began, which the next start would undo', () => {
  const { root } = fixture();
  const at = restorePlace(root);
  fs.mkdirSync(at.previous, { recursive: true });
  const sync = fs.fsyncSync;
  let wasInPlace = false;
  vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
    if (fs.existsSync(at.record)) {
      wasInPlace = true;
      throw Object.assign(new Error('the disk is gone'), { code: 'EIO' });
    }
    sync(fd);
  });

  expect(() => recordRestore(at, { backup: '/weekly', databases: ['database'], media: 'added' })).toThrow('the disk is gone');
  expect(wasInPlace).toBe(true);
  expect(fs.readdirSync(at.folder)).toEqual(['previous']);
});
