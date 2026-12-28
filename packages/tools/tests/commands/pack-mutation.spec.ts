import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, vi } from 'vitest';
import { _appDataPaths, _appDirOf, resolveAppEnvironment } from '@apackdev/sdk/utils';
import { findDatabaseWriter, publishRunningApp } from '@apackdev/host/database';
import { withPackMutation } from '../../src/app/pack-mutation.ts';

it('puts back what a restore had begun to replace, before a pack is held to the settings that are in it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-mutation-'));
  const context = resolveAppEnvironment({ env: 'production', userDataDir: root });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const { database } = _appDataPaths(root);
    const restore = path.join(_appDirOf(root), 'restore');
    fs.mkdirSync(database, { recursive: true });
    fs.mkdirSync(path.join(restore, 'previous', 'database'), { recursive: true });
    fs.writeFileSync(path.join(database, 'data'), 'of the backup');
    fs.writeFileSync(path.join(restore, 'previous', 'database', 'data'), 'from before');
    fs.writeFileSync(path.join(restore, 'record.json'), JSON.stringify({ backup: '/weekly', databases: ['database'], media: 'kept' }));

    const found = await withPackMutation(context, 'install', async () => fs.readFileSync(path.join(database, 'data'), 'utf8'));

    expect(found).toBe('from before');
    expect(warn.mock.calls.flat()).toEqual(['Restoring the backup /weekly was cut short: the data from before it was put back']);
  } finally {
    warn.mockRestore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it('serializes pack changes with database writes and refuses a running app', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-mutation-'));
  const context = resolveAppEnvironment({ env: 'production', userDataDir: root });
  const run = vi.fn();
  try {
    await withPackMutation(context, 'install', async () => {
      expect(findDatabaseWriter(root)).not.toBeNull();
      await expect(withPackMutation(context, 'uninstall', run)).rejects.toThrow();
      expect(run).not.toHaveBeenCalled();
    });
    expect(findDatabaseWriter(root)).toBeNull();
    const stop = publishRunningApp(root);
    try {
      await expect(withPackMutation(context, 'install', run)).rejects.toThrow('Quit the app');
      expect(run).not.toHaveBeenCalled();
      expect(findDatabaseWriter(root)).toBeNull();
    } finally {
      stop();
    }
    await expect(
      withPackMutation(context, 'upgrade', async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    expect(findDatabaseWriter(root)).toBeNull();
    await withPackMutation(context, 'uninstall', run);
    expect(run).toHaveBeenCalledOnce();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
