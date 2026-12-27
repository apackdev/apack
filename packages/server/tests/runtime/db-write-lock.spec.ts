// The API refuses to boot while a tool (`apack db`) is changing the data dir's database: opening it would overwrite
// that change from this process's memory. See @apackdev/host/database's write lock.
import * as fs from 'node:fs';
import { holdDatabaseWriteLock } from '@apackdev/host/database';
import { _getDatabasePath } from '@apackdev/sdk/utils';
import { expect, it } from 'vitest';
import { startApp } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';

const dataDir = useDataDir('db-write-lock');

it('refuses to start while a tool holds the database, naming it, and opens nothing', async () => {
  const lock = holdDatabaseWriteLock(dataDir, 'apack db reset');
  try {
    await expect(startApp()).rejects.toThrow(
      new RegExp(`The database in ${dataDir} is being changed by apack db reset \\(pid ${process.pid}\\)`),
    );
    expect(fs.existsSync(_getDatabasePath())).toBe(false);
  } finally {
    lock.release();
  }
});
