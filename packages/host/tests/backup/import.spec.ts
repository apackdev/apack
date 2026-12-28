import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { EARS } from '@apackdev/sdk/ears';
import { bindHost } from '@apackdev/sdk/runtime';
import { unbindHost } from '@apackdev/sdk/runtime/internals';
import { testPack } from '@apackdev/host/testing';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { databaseBackupStore, importDatabase, isHalfRestored } from '../../src/backup/index.ts';
import { openDatabaseStore, readDatabase, type OpenStore } from '../../src/database/open.ts';
import { readInstalledSchema } from '../../src/database/schema.ts';
import { createSettingsBackupValidator } from '../../src/features/settings/be/backup.ts';
import { settingsCatalogOf } from '../../src/packs/catalog.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import type { StopPack } from '../../src/packs/runtime/start.ts';
import { createHostRuntime } from '../../src/services/index.ts';
import { _openTestRunHistory, testRootEvents } from '@apackdev/sdk/testing';
import {
  installed,
  packStoring,
  tempDir,
  removeTempDirs,
  schemaContext,
  schemaWith,
  openWithTypes,
  writeData,
} from '../database/fixtures.ts';

const stores: OpenStore[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  unbindHost();
  for (const store of stores.splice(0)) store.close();
  removeTempDirs();
});
const log = { info: () => {}, warn: () => {} };
const validate = createSettingsBackupValidator(settingsCatalogOf([]));

const note = (id: string) => id as EARS.EntityId;

/** The ids of the notes in the database at `dir` */
const notesAt = (dir: string) => readDatabase(dir, (ears) => ears.query.of('Note').ids());

async function fixture(settings: unknown = {}) {
  const source = tempDir('settings-backup-source-');
  writeData(source, (ears) => ears.create('Settings', { id: 'Settings-app' as EARS.EntityId, data: settings }));
  const backup = tempDir('settings-backup-candidate-');
  fs.cpSync(_appDataPaths(source).database, path.join(backup, 'database'), { recursive: true });
  fs.writeFileSync(path.join(backup, 'metadata.json'), JSON.stringify({ databases: ['database'] }));
  // The backup's database declares the notes the cases write, as the app's would
  const original = openWithTypes(path.join(backup, 'database'), ['Note']);
  original.ears.create('Note', { id: note('Note-candidate') });
  original.close();
  fs.mkdirSync(path.join(backup, 'media'));
  fs.writeFileSync(path.join(backup, 'media', 'asset.txt'), 'candidate');
  const current = tempDir('settings-backup-current-');
  const paths = _appDataPaths(current);
  const store = openDatabaseStore({
    path: paths.database,
    schema: schemaWith(readInstalledSchema(schemaContext(current)), ['Note', 'Relic']),
  });
  stores.push(store);
  store.ears.create('Note', { id: note('Note-current') });
  return { backup, store, engine: store.engine, notes: store.ears, current, media: paths.media, folder: path.dirname(paths.database) };
}

function appData(f: Awaited<ReturnType<typeof fixture>>, packs = createPackRegistry(), stopPack: StopPack = async () => {}) {
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', f.current);
  const runtime = createHostRuntime({
    runHistory: _openTestRunHistory(),
    data: f.store,
    packs,
    stopPack,
    appVersion: '1.0.0',
    transport: { rootEvents: testRootEvents },
  });
  bindHost(runtime);
  return runtime.services.appData;
}

it('names the pack whose rows it brings back while that doesn’t run, and only the type of rows no pack declared', async () => {
  const f = await fixture();
  f.notes.transact(() => {
    f.notes.create('Relic');
    // One in the trash comes back as well, so it counts
    f.notes.trash(f.notes.create('Relic'));
  });
  const packs = createPackRegistry();
  // Installed and turned off, so nothing registered what it stores
  const { packsDir } = schemaContext(f.current);
  const dir = installed(f.current, { ...packStoring('notebook', 'Note'), name: 'Notebook' });
  packs.refreshCatalog(
    packsDir,
    new Map([['notebook', { id: 'notebook', name: 'Notebook', version: '1.0.0', dir, enabled: false, installedAt: '' }]]),
  );
  const service = appData(f, packs);

  const backup = await service.exportBackup(tempDir('settings-backup-made-'), { name: 'made here' });
  expect((await service.importBackup(backup)).unknownEntityTypes).toEqual([
    { type: 'Note', count: 1, pack: 'Notebook' },
    { type: 'Relic', count: 2 },
  ]);
  expect(f.notes.query.of('Note').ids()).toEqual(['Note-current']);
});

it('stops a pack of which a migration fails over the rows it brings back, and brings them back all the same', async () => {
  const f = await fixture();
  const packs = createPackRegistry();
  const up = () => {
    throw new Error(`no title in ${f.notes.query.of('Note').ids()}`);
  };
  packs.registerPack(
    testPack({ id: 'notebook', name: 'Notebook', migrations: { pack: { '1.0.0': { description: 'Give every note a title', up } } } }),
  );
  const stopped = vi.fn<StopPack>(async () => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await appData(f, packs, stopped).importBackup(f.backup);

  expect(stopped.mock.calls).toEqual([['notebook', 'its migration to 1.0.0 failed: no title in Note-candidate']]);
  expect(f.notes.query.of('Note').ids()).toEqual(['Note-candidate']);
});

it('restores the incumbent when installing the imported data fails', async () => {
  const f = await fixture();
  const service = appData(f);
  vi.spyOn(f.engine.admin, 'replaceWith').mockImplementationOnce(() => {
    throw new Error('candidate refused');
  });
  await expect(service.importBackup(f.backup)).rejects.toThrow('candidate refused');
  expect(f.notes.query.of('Note').ids()).toEqual(['Note-current']);
  expect(fs.existsSync(f.media)).toBe(false);
  expect(fs.readdirSync(f.folder)).not.toContain('restore');
});

it('preserves the recovery error and a durable copy when import and restoring both fail', async () => {
  const f = await fixture();
  const service = appData(f);
  vi.spyOn(f.engine.admin, 'replaceWith').mockImplementation(() => {
    throw new Error('replace failed');
  });
  let failure: unknown;
  try {
    await service.importBackup(f.backup);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AggregateError);
  const previous = (failure as AggregateError).message.split('saved in ')[1];
  expect(previous).toBe(path.join(f.folder, 'restore', 'previous'));
  expect(notesAt(path.join(previous, 'database'))).toEqual(['Note-current']);

  // Emptied, the app has nothing left that the next start could put back
  await service.reset();
  expect(isHalfRestored(f.current)).toBe(false);
  expect(fs.readdirSync(f.folder)).not.toContain('restore');
});

it('refuses invalid settings before entering replacement or touching the live database', async () => {
  const { backup, engine, notes, media } = await fixture({ app: { projects: 'invalid' } });
  const replace = vi.fn();
  const replaceWith = vi.spyOn(engine.admin, 'replaceWith');
  await expect(
    importDatabase({ database: databaseBackupStore(engine) }, backup, media, { validate, log, withReplacement: replace }),
  ).rejects.toThrow();
  expect(replace).not.toHaveBeenCalled();
  expect(replaceWith).not.toHaveBeenCalled();
  expect(notes.query.of('Note').ids()).toEqual(['Note-current']);
});

it('installs the validated copy even when the original backup is removed after preflight', async () => {
  const { backup, engine, notes, media } = await fixture();
  await importDatabase({ database: databaseBackupStore(engine) }, backup, media, {
    validate,
    log,
    withReplacement: async (replace) => {
      fs.rmSync(backup, { recursive: true });
      return replace();
    },
  });
  expect(notes.query.of('Note').ids()).toEqual(['Note-candidate']);
  expect(fs.readFileSync(path.join(media, 'asset.txt'), 'utf8')).toBe('candidate');
});

it('restores live data and the absence of media when accepting the imported data fails', async () => {
  const { backup, engine, notes, media } = await fixture();
  const accept = vi.fn(async () => {
    expect(notes.query.of('Note').ids()).toEqual(['Note-candidate']);
    throw new Error('refused');
  });
  await expect(importDatabase({ database: databaseBackupStore(engine) }, backup, media, { validate, log, accept })).rejects.toThrow(
    'refused',
  );
  expect(accept).toHaveBeenCalled();
  expect(notes.query.of('Note').ids()).toEqual(['Note-current']);
  expect(fs.existsSync(media)).toBe(false);
});
