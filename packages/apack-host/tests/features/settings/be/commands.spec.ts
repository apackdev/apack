// What a window asks of the app's settings, and what every window following them is shown
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { boundEars, untypedUpsert } from '@apackdev/sdk/ears';
import { AppDataBusyError } from '@apackdev/sdk/services';
import { resetTestData, startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import { HOST_ENTITY_TYPES } from '../../../../src/app-state/index.ts';
import { createSettingsStore, SETTINGS_ENTITY } from '../../../../src/features/settings/be/store.ts';
import { runHostFeatures } from '../../host-features.ts';

const registry = createNativePackTestRegistry();
const store = createSettingsStore({ ears: boundEars, catalog: registry.settingsCatalog, onCatalogChanged: registry.onCatalogChanged });
/** What emptying the app does in the running case */
let reset: () => Promise<void>;
startTestRuntime({
  packs: registry,
  settings: store,
  entityTypes: HOST_ENTITY_TYPES,
  serviceOverrides: new Map<string, unknown>([['appData', { reset: () => reset() }]]),
});
let host: ReturnType<typeof runHostFeatures>;

const panel = { kind: 'feature', featureRef: 'demo/panel' } as const;
const definition = { defaults: { count: 1 }, schema: { type: 'object', properties: { count: { type: 'integer' } }, required: ['count'] } };

beforeEach(() => {
  resetTestData();
  reset = async () => {};
  registry.registerPack({ id: 'demo', features: { panel: { settings: definition } } });
  host = runHostFeatures(registry);
});

afterEach(() => {
  host[Symbol.dispose]();
  registry.unregisterPack('demo');
  if (registry.getPackRegistration('brain-pack')) registry.unregisterPack('brain-pack');
});

it('stores a change, shows it to whoever follows, and then answers', async () => {
  const order: string[] = [];
  const followed = host.follow('settings', 'snapshot');
  await Promise.resolve();
  store.onChange(() => order.push(`stored ${JSON.stringify(store.get(panel))}`));

  const answer = host.ask('settings', 'update', { target: panel, path: ['count'], value: 2 });
  // Shown by the time the change is made, so ahead of the answer on any link
  expect(followed.last()).toMatchObject({ snapshot: { values: { features: { 'demo/panel': { count: 2 } } } } });
  expect(await answer).toEqual({ ok: true, value: undefined });
  expect(order).toEqual(['stored {"count":2}']);

  expect(await host.ask('settings', 'reset', { target: panel })).toEqual({ ok: true, value: undefined });
  expect(store.get(panel)).toEqual({ count: 1 });
  followed.stop();
});

it('refuses a change with every reason, stores nothing and shows nothing', async () => {
  const followed = host.follow('settings', 'snapshot');
  await Promise.resolve();
  const refused = await host.ask('settings', 'update', { target: panel, path: ['count'], value: 'two' });
  expect(refused).toEqual({
    ok: false,
    failure: { kind: 'refused', message: expect.stringContaining('integer'), problems: [expect.stringContaining('integer')] },
  });
  const { runId } = store.getSnapshot();
  const stale = { runId, expected: { exists: true, value: 7 } };
  expect(await host.ask('settings', 'update', { target: panel, path: ['count'], value: 3, condition: stale })).toMatchObject({
    ok: false,
    failure: { kind: 'refused', problems: [expect.stringContaining('changed since editing began')] },
  });
  expect(store.getOverrides()).toEqual({});
  expect(followed.updates).toHaveLength(1);
  // The user's to put right, so nothing is reported as the app's
  expect(takeSystemErrors()).toEqual([]);
  followed.stop();
});

it('resets the one setting a request names and keeps the choices beside it', async () => {
  const app = { kind: 'app' } as const;
  store.set(app, ['personal', 'name'], 'Ada');
  store.set(app, ['personal', 'phoneNumber'], '123');
  expect(await host.ask('settings', 'reset', { target: app, path: ['personal', 'name'] })).toEqual({ ok: true, value: undefined });
  expect(store.getOverrides()).toEqual({ app: { personal: { phoneNumber: '123' } } });
});

it('replaces and resets the whole document', async () => {
  const next = store.getAll();
  next.features['demo/panel'] = { count: 5 };
  expect(await host.ask('settings', 'replace', { data: next })).toMatchObject({ ok: true });
  expect(store.get(panel)).toEqual({ count: 5 });
  expect(await host.ask('settings', 'resetAll')).toMatchObject({ ok: true });
  expect(store.getOverrides()).toEqual({});
});

it('empties the app and starts the brain over, where a pack plays it', async () => {
  const told: string[] = [];
  const stop = testRootEvents.onIncoming(({ to, event }) => told.push(`${to} ${event.type}`));
  expect(await host.ask('settings', 'resetApp')).toEqual({ ok: true, value: undefined });
  expect(told).toEqual([]);

  registry.registerPack({ id: 'brain-pack', features: { brain: { designation: 'brain' } } });
  expect(await host.ask('settings', 'resetApp')).toEqual({ ok: true, value: undefined });
  expect(told).toEqual(['brain-pack/brain RESTART_BRAIN']);
  stop();
});

it('says when the app cannot be emptied now, and what went wrong when it broke', async () => {
  registry.registerPack({ id: 'brain-pack', features: { brain: { designation: 'brain' } } });
  const told = vi.fn();
  const stop = testRootEvents.onIncoming(told);
  reset = async () => {
    throw new AppDataBusyError('A backup is being imported');
  };
  expect(await host.ask('settings', 'resetApp')).toEqual({
    ok: false,
    failure: { kind: 'busy', message: 'A backup is being imported' },
  });
  expect(takeSystemErrors()).toEqual([]);

  reset = async () => {
    throw new Error('disk full');
  };
  expect(await host.ask('settings', 'resetApp')).toEqual({ ok: false, failure: { kind: 'failed', message: 'disk full' } });
  expect(takeSystemErrors()).toMatchObject([{ operation: 'resetApp', severity: 'diagnostic' }]);
  expect(told).not.toHaveBeenCalled();
  stop();
});

// Last: the store stays in recovery until the app starts again
it('shows settings that need repair as such, and repairs the ones the user names', async () => {
  untypedUpsert(SETTINGS_ENTITY, { id: `${SETTINGS_ENTITY}-app`, data: { features: { 'demo/panel': { count: 'many' } } } } as never);
  store.enterRecovery();
  const followed = host.follow('settings', 'snapshot');
  await Promise.resolve();
  const { recovery } = followed.last() as { recovery: NonNullable<ReturnType<typeof store.getRecovery>> };
  expect(recovery.problems).toEqual([{ target: panel, path: ['count'], message: 'must be integer' }]);

  expect(
    await host.ask('settings', 'recover', { request: { version: { ...recovery.version, revision: 99 }, reset: [panel] } }),
  ).toMatchObject({
    ok: false,
    failure: { kind: 'refused' },
  });
  expect(await host.ask('settings', 'recover', { request: { version: recovery.version, reset: [panel] } })).toMatchObject({ ok: true });
  expect(followed.last()).toMatchObject({ recovery: { problems: [] } });
  followed.stop();
});
