// Who may write outside a unit. The engine refuses every bare write once the app runs (`WROTE_OUTSIDE_A_STEP`), so what a
// caller of the app's own services can't know, that there is a unit to open, those services do for it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { state, type PortOutcome } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import { number } from '@apackdev/sdk/define';
import { _packSettings } from '@apackdev/sdk/services';
import { _openTestDatabase, _openTestRunHistory, testRootEvents } from '@apackdev/sdk/testing';
import { bindHost } from '@apackdev/sdk/runtime';
import { createBus, type BackendBus } from '../../src/bus/index.ts';
import { openDatabaseStore } from '../../src/database/open.ts';
import { runnablePack, writeBuild } from '../../src/testing/builds.ts';
import { createApplicationSystem, createPacks, hostPack } from '../../src/features/index.ts';
import { SettingsRefusedError } from '../../src/features/settings/document.ts';
import { HOST_ENTITIES } from '../../src/app-state/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import { createHostRuntime } from '../../src/services/index.ts';
import { createViewHost } from '../../src/views/index.ts';

const undo: Array<() => void> = [];
afterEach(() => {
  for (const step of undo.splice(0).reverse()) step();
});

/** The app over a database in memory, or over one in `userDataDir`, whose schema is what the registered packs say it is */
function startApp({ userDataDir }: { userDataDir?: string } = {}) {
  const packs = createPackRegistry();
  const data = userDataDir
    ? openDatabaseStore({ path: path.join(userDataDir, 'app.elmdb'), schema: packs })
    : _openTestDatabase({ rowRules: HOST_ENTITIES });
  const runHistory = _openTestRunHistory();
  const runtime = createHostRuntime({
    data,
    runHistory,
    transport: { rootEvents: testRootEvents },
    appVersion: '1.0.0',
    packs,
    stopPack: async () => {},
    endWork: async () => {},
  });
  undo.push(bindHost(runtime));
  const bus: BackendBus = createBus({
    registry: packs,
    transact: (fn) => runtime.ears.transact(fn),
    onOutgoing: () => {},
    listen: ({ send }) => testRootEvents.onSystemSend((message) => send({ type: 'INCOMING', message })),
  });
  packs.registerPack(
    hostPack({ application: createApplicationSystem(packs), packs: createPacks(packs, { send: (event) => bus.send(event) }) }),
  );
  bus.start();
  undo.push(() => {
    bus.stop();
    if (!userDataDir) return;
    data.engine.admin.close();
    runHistory.engine.admin.close();
  });
  const ask = (to: string, name: string, args: object = {}) =>
    new Promise<PortOutcome>((resolve) => bus.ask({ to, name, args, onProgress: () => {}, onDone: resolve }));
  return { runtime, packs, bus, ask };
}

/** A user's data folder that the app of the case has as its own */
function useDataDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'write-ownership-'));
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', dir);
  undo.push(() => {
    vi.unstubAllEnvs();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const fields = { count: number({ default: 1 }) };
const ownerPack = testPack({
  id: 'owner-pack',
  settings: { counting: { title: 'Counting', fields } },
  features: {
    caller: {
      system: state<{}, never, { SET_COUNT: { args: { value: number }; answer: void }; COMPLETE_ONBOARDING: { args: {}; answer: void } }>()(
        {
          answers: { SET_COUNT: ({ value }) => counting.set({ path: ['count'], value }), COMPLETE_ONBOARDING: () => completeOnboarding() },
        },
      ),
    },
  },
});
const counting = _packSettings<{}, { counting: typeof fields }>('owner-pack').packSettingsOf('counting');
let completeOnboarding = () => {};

describe('what the app writes for a caller outside every unit', () => {
  it('is that the user has been through the first steps', () => {
    const { onboarding } = startApp().runtime.services;
    expect(onboarding.isComplete()).toBe(false);
    onboarding.complete();
    expect(onboarding.isComplete()).toBe(true);
  });

  it('is a pack’s settings, except while the data is replaced, when only what replaces it may write them', async () => {
    const { runtime, packs } = startApp();
    packs.registerPack(ownerPack);
    counting.set({ path: ['count'], value: 42 });
    expect(counting.get()).toEqual({ count: 42 });
    counting.reset();
    expect(counting.get()).toEqual({ count: 1 });

    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const replacing = runtime.services.settings.whileReplacingData(async () => {
      counting.set({ path: ['count'], value: 55 });
      entered.resolve();
      await gate.promise;
    });
    await entered.promise;
    expect(() => counting.set({ path: ['count'], value: 99 })).toThrow(SettingsRefusedError);
    gate.resolve();
    await replacing;
    expect(counting.get()).toEqual({ count: 55 });
  });

  it('is everything of a pack that is installed, from a window and by its author', async () => {
    const userDataDir = useDataDir();
    const { runtime, ask } = startApp({ userDataDir });
    const packWith = (id: string, entityType: string) => {
      const { manifest, files } = runnablePack({
        definition: `{ id: '${id}', name: '${id}', features: { things: defineFeature({
          description: 'Things', entities: { ${entityType}: entity({ label: text() }) },
        }) } }`,
      });
      const source = path.join(userDataDir, `source-${id}`);
      writeBuild(path.join(source, 'dist'), manifest, { files });
      return source;
    };
    for (const [id, entityType, name, args] of [
      ['fresh-pack', 'FreshGadget', 'install', (source: string) => ({ packSlug: source, sourceKind: 'local' })],
      ['dev-pack', 'DevWidget', 'devInstall', (source: string) => ({ root: source })],
    ] as const) {
      expect(await ask('host/packs', name, args(packWith(id, entityType)))).toMatchObject({ ok: true, value: { packId: id } });
      runtime.ears.transact(() => runtime.ears.create(entityType, { label: 'made' }));
      expect(runtime.ears.query.of(entityType).ids(), 'an entity type the database knows from then on').toHaveLength(1);
    }
  });

  it('is an empty database, when the app is reset', async () => {
    const { runtime, ask } = startApp({ userDataDir: useDataDir() });
    runtime.services.onboarding.complete();
    expect(await ask('host/settings', 'resetApp')).toEqual({ ok: true, value: undefined });
    expect(runtime.services.onboarding.isComplete()).toBe(false);
  });
});

describe('what the app writes for a system in a step of it', () => {
  it('is part of that step, and refused where it would be refused outside', async () => {
    const { runtime, packs, bus, ask } = startApp();
    packs.registerPack(ownerPack);
    bus.send({ type: 'RELOAD_PACK', packId: 'owner-pack', systemIds: ['owner-pack/caller'] });
    const setCount = (value: unknown) => ask('owner-pack/caller', 'SET_COUNT', { value });

    expect(await setCount(7)).toEqual({ ok: true, value: undefined });
    expect(await setCount('seven')).toMatchObject({ ok: false });
    const gate = Promise.withResolvers<void>();
    const replacing = runtime.services.settings.whileReplacingData(() => gate.promise);
    expect(await setCount(99)).toMatchObject({ ok: false });
    gate.resolve();
    await replacing;
    expect(counting.get()).toEqual({ count: 7 });

    completeOnboarding = () => runtime.services.onboarding.complete();
    expect(await ask('owner-pack/caller', 'COMPLETE_ONBOARDING')).toEqual({ ok: true, value: undefined });
    expect(runtime.services.onboarding.isComplete()).toBe(true);
  });
});

it('takes and shows settings after a reset of the app that something else held up', async () => {
  useDataDir();
  const { runtime, packs, ask } = startApp();
  packs.registerPack(ownerPack);
  const heard = vi.fn();
  const views = createViewHost({ ears: () => runtime.ears, packs });
  undo.push(() => views.close());
  views.watch({ ref: 'host/settings', view: 'snapshot', args: {} }, heard);
  await expect.poll(() => heard.mock.calls.length).toBe(1);

  using claim = packs.claimPackOperation('another-pack');
  expect(claim).toBeTruthy();
  expect(await ask('host/settings', 'resetApp')).toMatchObject({ ok: false, failure: { kind: 'busy' } });

  counting.set({ path: ['count'], value: 42 });
  expect(heard.mock.lastCall?.[0]).toMatchObject({
    ok: true,
    value: { snapshot: { values: { packs: { 'owner-pack': { counting: { count: 42 } } } } } },
  });
});
