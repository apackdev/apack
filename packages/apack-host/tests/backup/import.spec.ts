import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createEarsEngine, type EARS, type EarsDatabase } from '@elmdb/ears';
import { untypedCreate } from '@apackdev/sdk/ears';
import { bindHost } from '@apackdev/sdk/runtime';
import { unbindHost } from '@apackdev/sdk/runtime/internals';
import { openDatabase } from '@elmdb/ears/database';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackManifest } from '@apackdev/pack-format';
import { _appDataPaths } from '@apackdev/sdk/utils';
import { databaseBackupStore, importDatabase } from '../../src/backup/index.ts';
import { openDatabaseStore } from '../../src/database/open.ts';
import { readInstalledSchema } from '../../src/database/schema.ts';
import { createSettingsBackupValidator } from '../../src/features/settings/be/backup.ts';
import { appSettingsDefinition } from '../../src/features/settings/be/app-definition.ts';
import type { StopPack } from '../../src/packs/runtime/start.ts';
import { createHostRuntime } from '../../src/services/index.ts';
import { createNativePackTestRegistry } from '../../src/testing/pack-registry.ts';
import { _openTestRunHistory, testRootEvents } from '@apackdev/sdk/testing';
import { tempDir, removeTempDirs, schemaContext, schemaWith, openWithTypes, writeData } from '../database/fixtures.ts';

const stores: EarsDatabase[] = [];
const retained: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  unbindHost();
  for (const store of stores.splice(0)) store.close();
  for (const dir of retained.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  removeTempDirs();
});
const log = { info: () => {}, warn: () => {} };
const validate = createSettingsBackupValidator({ revision: 0, app: appSettingsDefinition, packs: {}, features: {}, dependencies: {} });

const note = (id: string) => id as EARS.EntityId;

/** The ids of the notes in the database at `dir` */
function notesAt(dir: string): string[] {
  const database = openDatabase({ path: dir, readOnly: true });
  try {
    return createEarsEngine({ database }).query('Note').ids();
  } finally {
    database.close();
  }
}

async function fixture(settings: unknown = {}) {
  const source = tempDir('settings-backup-source-');
  await writeData(source, () => {
    untypedCreate('Settings', { id: 'Settings-app' as EARS.EntityId }).set('data', settings);
  });
  const backup = tempDir('settings-backup-candidate-');
  fs.cpSync(_appDataPaths(source).lmdb, path.join(backup, 'lmdb'), { recursive: true });
  fs.writeFileSync(path.join(backup, 'metadata.json'), JSON.stringify({ databases: ['lmdb'] }));
  // The backup's database declares the notes the cases write, as the app's would
  const original = openWithTypes(path.join(backup, 'lmdb'), ['Note']);
  original.engine.create('Note', { id: note('Note-candidate') });
  original.database.close();
  fs.mkdirSync(path.join(backup, 'media'));
  fs.writeFileSync(path.join(backup, 'media', 'asset.txt'), 'candidate');
  const current = tempDir('settings-backup-current-');
  const paths = _appDataPaths(current);
  const { database, engine } = openDatabaseStore({
    path: paths.lmdb,
    schema: schemaWith(readInstalledSchema(schemaContext(current)), ['Note', 'Relic']),
  });
  stores.push(database);
  const notes = engine;
  notes.create('Note', { id: note('Note-current') });
  return { backup, database, engine, notes, current, media: paths.media };
}

function appData(f: Awaited<ReturnType<typeof fixture>>, packs = createNativePackTestRegistry(), stopPack: StopPack = async () => {}) {
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', f.current);
  const runtime = createHostRuntime({
    runHistory: _openTestRunHistory(),
    database: f.database,
    engine: f.engine,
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
  f.engine.create('Relic');
  const manifest: PackManifest = { id: 'notebook', name: 'Notebook', version: '1.0.0', data: { entities: { Note: {} } } };
  const packs = createNativePackTestRegistry();
  // Installed and turned off, so nothing registered what it declares
  packs.catalog.replace([
    {
      dir: '/packs/notebook',
      enabled: false,
      snapshot: {
        format: PACK_SNAPSHOT_FORMAT,
        declarationRevision: _declarationRevision(manifest),
        manifest,
        types: { entities: {}, relKinds: {}, roles: {} },
        entityDestinations: {},
        facades: {},
      },
    },
  ]);
  const service = appData(f, packs);

  const backup = await service.exportBackup(tempDir('settings-backup-made-'), { name: 'made here' });
  expect((await service.importBackup(backup)).unknownEntityTypes).toEqual([
    { type: 'Note', count: 1, pack: 'Notebook' },
    { type: 'Relic', count: 1 },
  ]);
  expect(f.notes.query('Note').ids()).toEqual(['Note-current']);
});

it('stops a pack of which a migration fails over the rows it brings back, and brings them back all the same', async () => {
  const f = await fixture();
  const migration = { description: 'Give every note a title', up: 'migration.ts#up' };
  const manifest: PackManifest = { id: 'notebook', name: 'Notebook', version: '1.0.0', migrations: { pack: { '1.0.0': migration } } };
  const packs = createNativePackTestRegistry();
  packs.registerPack(
    {
      id: manifest.id,
      migrations: {
        pack: [
          {
            target: '1.0.0',
            description: migration.description,
            up: () => {
              throw new Error(`no title in ${f.notes.query('Note').ids()}`);
            },
          },
        ],
      },
    },
    { id: manifest.id, name: manifest.name, version: '1.0.0', manifest, dir: '/packs/notebook', declarationRevision: 'fixture' },
  );
  const stopped = vi.fn<StopPack>(async () => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});

  await appData(f, packs, stopped).importBackup(f.backup);

  expect(stopped.mock.calls).toEqual([['notebook', 'its migration to 1.0.0 failed: no title in Note-candidate']]);
  expect(f.notes.query('Note').ids()).toEqual(['Note-candidate']);
});

it('restores the incumbent when installing the imported data fails', async () => {
  const f = await fixture();
  const service = appData(f);
  vi.spyOn(f.database, 'replaceWith').mockImplementationOnce(() => {
    throw new Error('candidate refused');
  });
  await expect(service.importBackup(f.backup)).rejects.toThrow('candidate refused');
  expect(f.notes.query('Note').ids()).toEqual(['Note-current']);
  expect(fs.existsSync(f.media)).toBe(false);
  expect(fs.readdirSync(path.dirname(f.database.path)).filter((name) => name.startsWith('.apack-import-'))).toEqual([]);
});

it('preserves the recovery error and a durable copy when import and restoring both fail', async () => {
  const f = await fixture();
  const service = appData(f);
  vi.spyOn(f.database, 'replaceWith').mockImplementation(() => {
    throw new Error('replace failed');
  });
  let failure: unknown;
  try {
    await service.importBackup(f.backup);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AggregateError);
  const rollback = (failure as AggregateError).message.split('retained at ')[1];
  retained.push(path.dirname(rollback));
  expect(path.dirname(path.dirname(rollback))).toBe(path.dirname(f.database.path));
  expect(notesAt(path.join(rollback, 'lmdb'))).toEqual(['Note-current']);
});

it('refuses invalid settings before entering replacement or touching the live database', async () => {
  const { backup, database, notes, media } = await fixture({ app: { projects: 'invalid' } });
  const replace = vi.fn();
  const replaceWith = vi.spyOn(database, 'replaceWith');
  await expect(
    importDatabase({ lmdb: databaseBackupStore(database) }, backup, media, { validate, log, withReplacement: replace }),
  ).rejects.toThrow();
  expect(replace).not.toHaveBeenCalled();
  expect(replaceWith).not.toHaveBeenCalled();
  expect(notes.query('Note').ids()).toEqual(['Note-current']);
});

it('installs the validated copy even when the original backup is removed after preflight', async () => {
  const { backup, database, notes, media } = await fixture();
  await importDatabase({ lmdb: databaseBackupStore(database) }, backup, media, {
    validate,
    log,
    withReplacement: async (replace) => {
      fs.rmSync(backup, { recursive: true });
      return replace();
    },
  });
  expect(notes.query('Note').ids()).toEqual(['Note-candidate']);
  expect(fs.readFileSync(path.join(media, 'asset.txt'), 'utf8')).toBe('candidate');
});

it('restores live data and the absence of media when accepting the imported data fails', async () => {
  const { backup, database, notes, media } = await fixture();
  const accept = vi.fn(async () => {
    expect(notes.query('Note').ids()).toEqual(['Note-candidate']);
    throw new Error('refused');
  });
  await expect(importDatabase({ lmdb: databaseBackupStore(database) }, backup, media, { validate, log, accept })).rejects.toThrow(
    'refused',
  );
  expect(accept).toHaveBeenCalled();
  expect(notes.query('Note').ids()).toEqual(['Note-current']);
  expect(fs.existsSync(media)).toBe(false);
});
