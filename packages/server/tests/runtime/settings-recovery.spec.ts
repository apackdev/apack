// What the app starts as when its stored settings aren't what the installed packs' declarations say: the host's own
// features and no pack, until the user has repaired them and started it again
import { loadAppPacks, startPacks } from '@apackdev/host/packs/runtime';
import type { EARS } from '@apackdev/sdk';
import type { UntypedAskOutcome } from '@apackdev/sdk/events';
import type { ViewUpdate } from '@apackdev/sdk/framework';
import { expect, it, vi } from 'vitest';
import { startApp, type App } from '../../src/runtime/index.ts';
import { useDataDir } from '../_support/data-dir.ts';
import { installPack } from '../_support/installed-pack.ts';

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
useDataDir('settings-recovery');
// Its declarations are what the stored settings are held to. Its code running is a failure of the case
await installPack(
  {
    id: 'memo',
    name: 'Memo',
    version: '1.0.0',
    features: {
      notes: {
        description: 'Notes',
        settings: { defaults: { limit: 10 }, schema: { type: 'object', properties: { limit: { type: 'integer' } }, required: ['limit'] } },
      },
    },
  },
  `(() => { throw new Error('must not activate during recovery') })()`,
);

/** `app` as a window has it: what it asks the settings feature, and what it is shown first of a view it starts following */
const window = (app: App) => ({
  ask: (name: string, args: object) =>
    new Promise<UntypedAskOutcome>((onDone) => {
      app.bus.ask({ to: 'host/settings', name, args, client: 'recovery-window', onProgress: () => {}, onDone });
    }),
  shown: (ref: string, view: string) =>
    new Promise<ViewUpdate>((resolve) => {
      const following = app.views.watch({ ref, view, args: {} }, (update) => {
        following.stop();
        resolve(update);
      });
    }),
});

it('runs the app alone while stored settings are invalid, takes their repair, and runs the packs from the next boot', async () => {
  const app = await startApp();
  const { ask, shown } = window(app);
  expect(loadAppPacks).not.toHaveBeenCalled();
  expect(startPacks).not.toHaveBeenCalled();
  const { settings } = app.services;
  const recovery = settings.getRecovery()!;
  expect(recovery.problems).toContainEqual({ target: { kind: 'app' }, path: ['projects'], message: 'must be array' });
  expect(recovery.problems).toContainEqual({
    target: { kind: 'feature', featureRef: 'memo/notes' },
    path: ['limit'],
    message: 'must be integer',
  });
  expect(() => settings.getSnapshot()).toThrow("aren't valid");
  expect(await shown('host/settings', 'snapshot')).toMatchObject({ ok: true, value: { recovery: { problems: recovery.problems } } });

  // What is installed shows, and nothing of it can be changed
  expect(await shown('host/packs', 'list')).toMatchObject({ ok: true, value: { packs: [{ id: 'memo' }] } });
  expect(app.packs.getPackRegistration('host')?.features?.packs?.commands).toBeUndefined();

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
  expect(() => app.packs.catalog.assertPackSettings({ id: 'candidate', name: 'Candidate', version: '1.0.0' })).toThrow('Restart apack');
  expect(loadAppPacks).not.toHaveBeenCalled();
  expect(startPacks).not.toHaveBeenCalled();
  fixture.data = settings.getOverrides();
  await app.stop();

  await using restarted = await startApp();
  expect(loadAppPacks).toHaveBeenCalledTimes(1);
  expect(startPacks).toHaveBeenCalledTimes(1);
  expect(restarted.services.settings.getRecovery()).toBeUndefined();
  expect(await window(restarted).shown('host/settings', 'snapshot')).toMatchObject({
    ok: true,
    value: { snapshot: { values: { app: { projects: [] } } } },
  });
});
