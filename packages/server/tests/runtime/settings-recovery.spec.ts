import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { _declarationRevision, PACK_SNAPSHOT_FORMAT, type PackManifest } from '@apackdev/pack-format';
import { PACK_LAYOUT, sealPackBuild } from '@apackdev/host/packs';
import type { UntypedAskOutcome } from '@apackdev/sdk/events';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { unbindHost } from '@apackdev/sdk/runtime/internals';
import { _settingsAdmin } from '@apackdev/sdk/services';
import type { EARS } from '@apackdev/sdk';

const fixture = vi.hoisted(() => ({ data: { app: { projects: 'invalid' }, features: { 'memo/notes': { limit: 'invalid' } } } as unknown }));
vi.mock('@apackdev/host/database', async (importOriginal) => {
  const { _openTestDatabase } = await import('@apackdev/sdk/testing');
  return {
    ...(await importOriginal<typeof import('@apackdev/host/database')>()),
    openDatabaseStore: ({ schema }: import('@apackdev/host/database').DatabaseStoreOptions) => {
      const { database, engine } = _openTestDatabase({ entityTypes: [...schema.getRegisteredEntityTypes()] });
      // The database as the app reads it: an engine over it, holding the settings row
      engine.admin.bulkLoadAttr('Settings-app' as EARS.EntityId, 'data' as EARS.AttrKind, fixture.data);
      return { engine, database };
    },
  };
});
vi.mock('@apackdev/host/packs/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/packs/runtime')>()),
  loadAppPacks: vi.fn(() => ({ loaded: [] })),
  startPacks: vi.fn(),
}));
const { loadAppPacks, startPacks } = await import('@apackdev/host/packs/runtime');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-settings-recovery-'));
vi.stubEnv('APACK_ENV', 'test');
vi.stubEnv('APACK_USER_DATA_DIR', dataDir);
vi.stubEnv('SHIPPED_PACKS_DIR', '');
// A complete data-only installed declaration. Executing its runtime is a fixture failure.
const packDir = path.join(resolveAppEnvironment({ env: 'test', userDataDir: dataDir }).packsDir, 'memo');
fs.mkdirSync(path.join(packDir, 'types'), { recursive: true });
fs.mkdirSync(path.join(packDir, 'runtime'), { recursive: true });
const manifest: PackManifest = {
  id: 'memo',
  name: 'Memo',
  version: '1.0.0',
  features: {
    notes: {
      description: 'Notes',
      settings: { defaults: { limit: 10 }, schema: { type: 'object', properties: { limit: { type: 'integer' } }, required: ['limit'] } },
    },
  },
};
fs.writeFileSync(path.join(packDir, PACK_LAYOUT.manifest), JSON.stringify(manifest));
fs.writeFileSync(
  path.join(packDir, PACK_LAYOUT.snapshot),
  JSON.stringify({
    format: PACK_SNAPSHOT_FORMAT,
    manifest,
    declarationRevision: _declarationRevision(manifest),
    types: { entities: {}, relKinds: {}, roles: {} },
    entityDestinations: {},
    facades: {},
  }),
);
fs.writeFileSync(path.join(packDir, PACK_LAYOUT.runtimeEntry), 'throw new Error("must not activate during recovery");');
sealPackBuild(packDir, manifest);
const backend = await import('../../src/runtime/index.ts');
afterAll(() => {
  backend.backendActor?.stop();
  unbindHost();
  fs.rmSync(dataDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

/** Asks the settings feature as a window does */
const ask = (name: string, args: object) =>
  new Promise<UntypedAskOutcome>((onDone) => {
    backend.backendActor.ask({ to: 'host/settings', name, args, client: 'recovery-window', onProgress: () => {}, onDone });
  });
/** What a window that starts following `view` is shown first */
const shown = (ref: string, view: string) =>
  new Promise<ViewUpdate>((resolve) => {
    const following = backend.appViews.watch({ ref, view, args: {} }, (update) => {
      following.stop();
      resolve(update);
    });
  });

it('runs the app alone while stored settings are invalid, takes their repair, and runs the packs from the next boot', async () => {
  await backend.setupBackend();
  expect(loadAppPacks).not.toHaveBeenCalled();
  expect(startPacks).not.toHaveBeenCalled();
  const settings = _settingsAdmin();
  const recovery = settings.getRecovery()!;
  expect(recovery.problems).toContainEqual({ target: { kind: 'app' }, path: ['projects'], message: 'must be array' });
  expect(recovery.problems).toContainEqual({
    target: { kind: 'feature', featureRef: 'memo/notes' },
    path: ['limit'],
    message: 'must be integer',
  });
  expect(() => settings.getSnapshot()).toThrow('recovery');
  expect(await shown('host/settings', 'snapshot')).toMatchObject({ ok: true, value: { recovery: { problems: recovery.problems } } });

  // What is installed shows, and nothing of it can be changed
  expect(await shown('host/packs', 'list')).toMatchObject({ ok: true, value: { packs: [{ id: 'memo' }] } });
  expect(backend.appPacks.getPackRegistration('host')?.features?.packs?.commands).toBeUndefined();

  // Any change but the repair is refused
  const stored = settings.getOverrides();
  const refused = { ok: false, failure: { kind: 'refused' } };
  expect(await ask('update', { target: { kind: 'app' }, path: ['projects'], value: [] })).toMatchObject(refused);
  expect(await ask('resetAll', {})).toMatchObject(refused);
  expect(settings.getOverrides()).toEqual(stored);

  const reset = [{ kind: 'app' }, { kind: 'feature', featureRef: 'memo/notes' }];
  expect(await ask('recover', { request: { version: recovery.version, reset } })).toMatchObject({ ok: true });

  // A window that opens now is told of the restart the app needs, rather than shown an app without packs as if ready
  expect(await shown('host/settings', 'snapshot')).toMatchObject({ ok: true, value: { recovery: { problems: [] } } });
  expect(() => backend.appPacks.catalog.assertPackSettings({ id: 'candidate', name: 'Candidate', version: '1.0.0' })).toThrow(
    'Restart the app',
  );
  expect(loadAppPacks).not.toHaveBeenCalled();
  expect(startPacks).not.toHaveBeenCalled();
  fixture.data = settings.getOverrides();
  backend.backendActor.stop();
  // The run history's database, which the next boot opens again, as a restarted app's process does
  backend.appRunHistory?.database.close();
  unbindHost();
  await backend.setupBackend();
  expect(loadAppPacks).toHaveBeenCalledTimes(1);
  expect(startPacks).toHaveBeenCalledTimes(1);
  expect(_settingsAdmin().getRecovery()).toBeUndefined();
  expect(await shown('host/settings', 'snapshot')).toMatchObject({ ok: true, value: { snapshot: { values: { app: { projects: [] } } } } });
});
