import fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { Ears } from '@apackdev/sdk/ears';
import { importDatabase, type BackupStore } from '../../src/backup/index.ts';

// The order of a rollback, over stores whose files are text: each backup reads as an empty database. import.spec covers real ones
vi.mock('../../src/database/open.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/database/open.ts')>()),
  readDatabase: <T>(_dir: string, read: (ears: Pick<Ears, 'catalog' | 'getField'>) => T): T =>
    read({ catalog: () => ({ types: [], relations: [] }), getField: () => undefined }),
}));

const roots: string[] = [];
afterEach(() => {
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
  } satisfies BackupStore;
  return { root, primary, backup, media, store };
}

it('retains incumbent files through acceptance and restores them before the restored data is announced', async () => {
  const { root, primary, backup, media, store } = fixture();
  const read = () => fs.readFileSync(path.join(primary, 'data'), 'utf8');
  const restored = vi.fn(async () => {
    expect(read()).toBe('incumbent');
  });
  await expect(
    importDatabase({ database: store }, backup, media, {
      log,
      restored,
      accept: async () => {
        expect(read()).toBe('candidate');
        const pending = fs.readdirSync(root).find((name) => name.startsWith('.apack-import-'))!;
        expect(fs.readFileSync(path.join(root, pending, 'rollback/database/data'), 'utf8')).toBe('incumbent');
        throw new Error('hydration refused');
      },
    }),
  ).rejects.toThrow('hydration refused');
  expect(restored).toHaveBeenCalledOnce();
  expect(read()).toBe('incumbent');
  expect(fs.existsSync(media)).toBe(false);
  expect(fs.readdirSync(root).some((name) => name.startsWith('.apack-import-'))).toBe(false);
});

it('preserves both failures and the durable recovery path if the restored data is refused too', async () => {
  const { root, backup, media, store } = fixture();
  let failure: unknown;
  try {
    await importDatabase({ database: store }, backup, media, {
      log,
      accept: async () => {
        throw new Error('candidate hydration');
      },
      restored: async () => {
        throw new Error('incumbent hydration');
      },
    });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AggregateError);
  const aggregate = failure as AggregateError;
  expect(aggregate.errors.map((error) => error.message)).toEqual(['candidate hydration', 'incumbent hydration']);
  const recovery = aggregate.message.split('saved in ')[1];
  expect(path.dirname(path.dirname(recovery))).toBe(root);
  expect(fs.readFileSync(path.join(recovery, 'database/data'), 'utf8')).toBe('incumbent');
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
  const restored = vi.fn(async () => {
    expect(read()).toBe('incumbent');
  });
  await expect(importDatabase({ database: committedError }, backup, media, { log, restored })).rejects.toBe(failure);
  expect(replacements).toBe(2);
  expect(restored).toHaveBeenCalledOnce();
  expect(read()).toBe('incumbent');
  expect(fs.readdirSync(root).some((name) => name.startsWith('.apack-import-'))).toBe(false);
});
