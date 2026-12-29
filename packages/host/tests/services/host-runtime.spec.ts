// createHostRuntime assembles the app the SDK binds: the given bus and version, the engine, the registered packs,
// and the host's services over the store. A reset leaves the app as a fresh boot does.
import { testPack, type TestPack } from '@apackdev/host/testing';
import { entity } from '@apackdev/sdk/define';
import { AppDataBusyError } from '@apackdev/sdk/services';
import { state } from '@apackdev/state';
import { secretRedaction } from '../../src/secrets/redaction.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _bindEars, _registerWritingWork, type EARS } from '@apackdev/sdk/ears';
import { bindHost } from '@apackdev/sdk/runtime';
import { unbindHost } from '@apackdev/sdk/runtime/internals';
import { _openTestRunHistory, _openTestDatabase, testRootEvents } from '@apackdev/sdk/testing';
import { createHostRuntime } from '../../src/services/index.ts';
import { inference } from '../../src/services/inference.ts';
import { secrets } from '../../src/services/secrets.ts';
import { secretsStore } from '../../src/secrets/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';
import { startPacks, type StopPack } from '../../src/packs/runtime/start.ts';
import { HOST_ENTITIES } from '../../src/app-state/index.ts';
import { _getMediaPath } from '@apackdev/sdk/utils';
import { rm as removing } from 'node:fs/promises';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, rm: vi.fn(actual.rm) };
});

// What a reset does, in order; the host's migrations runners and external packs' applying record themselves here
const order = vi.hoisted((): string[] => []);
const appMigrations = vi.hoisted(() => ({ succeed: true }));
const packMigrations = vi.hoisted(() => ({ failed: [] as Array<{ packId: string; problem: string }> }));
vi.mock('../../src/migrations/index.ts', () => ({
  runAppMigrations: () => {
    order.push('migrations');
    return appMigrations.succeed;
  },
  runPackMigrations: ((packs) => {
    order.push(`pack migrations (${Array.from(packs, (p) => p.packId)})`);
    return packMigrations.failed;
  }) satisfies typeof import('../../src/migrations/index.ts').runPackMigrations,
}));
vi.mock('../../src/packs/runtime/apply.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/packs/runtime/apply.ts')>()),
  applyPacks: ((packs) => {
    order.push(`pack content (${Array.from(packs, (p) => p.id)})`);
    return [];
  }) satisfies typeof import('../../src/packs/runtime/apply.ts').applyPacks,
}));

const stopPack: StopPack = async (packId, problem) => void order.push(`stopped ${packId}, since ${problem}`);
const endWork = async () => void order.push('work ended');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'host-runtime-'));
process.env.APACK_ENV = 'test';
process.env.APACK_USER_DATA_DIR = dataDir;
afterAll(() => fs.rmSync(dataDir, { recursive: true, force: true }));

// The host's own rows (settings, onboarding) and a pack's `Memo`
const newData = () => _openTestDatabase({ entityTypes: ['Memo'], rowRules: HOST_ENTITIES });

/** A test run history whose database reset is watched */
function blockedHistory() {
  const runHistory = _openTestRunHistory();
  const reset = vi.spyOn(runHistory.engine.admin, 'clear');
  // A reset is under way until the promise it returned settles, which the cases await at `finish`
  return { runHistory, reset, finish: () => {} };
}

/** A pack that is installed, whose content is in its folder */
const installed = (pack: TestPack) => ({ ...testPack(pack), dir: `/nowhere/${pack.id}`, build: { revision: 'a build', files: {} } });

/** A pack's `onShutdown` that ends a turn after it was called */
const endingLate = (ended: () => void) => async () => {
  await new Promise((resolve) => setImmediate(resolve));
  ended();
};

describe('createHostRuntime', () => {
  describe('hearing another process committed', () => {
    const SETTINGS_ROW = 'Settings-app' as EARS.EntityId;
    function running() {
      const data = newData();
      const { engine, ears } = data;
      const told: string[] = [];
      const stopWatching = vi.spyOn(engine.admin, 'changedElsewhere').mockImplementation(() => {
        told.push('watches');
        return true;
      });
      let found = () => {};
      vi.spyOn(engine.admin, 'onFoundElsewhere').mockImplementation((listener) => {
        found = listener;
        return () => {};
      });
      const stopHearing = testRootEvents.onSystemSend((message) => {
        told.push(`${message.to} ${message.event.type}`);
      });
      const { runHistory } = blockedHistory();
      vi.spyOn(runHistory.engine.admin, 'onFoundElsewhere').mockImplementation(() => () => {});
      vi.spyOn(runHistory.engine.admin, 'changedElsewhere').mockImplementation(() => {
        told.push('run history watches');
        return true;
      });
      const packs = createPackRegistry();
      const runtime = createHostRuntime({
        runHistory,
        data,
        transport: { rootEvents: testRootEvents },
        appVersion: '1.2.3',
        packs,
        stopPack,
        endWork,
      });
      return {
        engine,
        ears,
        packs,
        runHistoryEngine: runHistory.engine,
        runtime,
        found: () => found(),
        told,
        stop: () => {
          stopHearing();
          stopWatching.mockRestore();
        },
      };
    }

    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const refreshed = ['watches', 'run history watches', 'host/bus DATA_CHANGED_ELSEWHERE'];

    it('reruns every watch and then tells the bus, once for a burst', () => {
      const { found, told, stop } = running();
      found();
      found();
      expect(told, 'not until the burst has passed').toEqual([]);
      vi.advanceTimersByTime(250);
      expect(told).toEqual(refreshed);
      found();
      vi.advanceTimersByTime(250);
      expect(told, 'a later one refreshes again').toEqual([...refreshed, ...refreshed]);
      stop();
    });

    it('tells the bus nothing when no other process committed', () => {
      const { engine, found, told, stop } = running();
      vi.mocked(engine.admin.changedElsewhere).mockImplementation(() => false);
      found();
      vi.advanceTimersByTime(250);
      expect(told, 'the run history is still asked, its watches its own').toEqual(['run history watches']);
      stop();
    });

    it('tells the bus and does not throw when the refresh fails, as it does on a database closed meanwhile', () => {
      const { engine, found, told, stop } = running();
      vi.mocked(engine.admin.changedElsewhere).mockImplementation(() => {
        throw new Error('The database is closed');
      });
      found();
      expect(() => vi.advanceTimersByTime(250), 'a throw in this timer would end the process').not.toThrow();
      expect(told).toEqual(['run history watches', 'host/bus DATA_CHANGED_ELSEWHERE']);
      stop();
    });

    it('refreshes the rest when the run history fails to answer', () => {
      const { runHistoryEngine, found, told, stop } = running();
      vi.mocked(runHistoryEngine.admin.changedElsewhere).mockImplementation(() => {
        throw new Error('The database is closed');
      });
      found();
      expect(() => vi.advanceTimersByTime(250), 'a throw in this timer would end the process').not.toThrow();
      expect(told).toEqual(['watches', 'host/bus DATA_CHANGED_ELSEWHERE']);
      stop();
    });

    it('takes a settings row another process wrote, and tells who follows settings', () => {
      const { ears, runtime, found, stop } = running();
      runtime.services.settings.getAll();
      const changes: string[] = [];
      const stopFollowing = runtime.services.settings.onChange((change) => changes.push(change));
      ears.transact(() => ears.upsert('Settings', { id: SETTINGS_ROW, data: { app: { personal: {} } } }));
      found();
      vi.advanceTimersByTime(250);
      expect(changes).toEqual(['written']);
      stopFollowing();
      stop();
    });

    it('still refreshes when reading the settings fails', () => {
      const { ears, found, told, stop } = running();
      const failing = vi.spyOn(ears, 'getField').mockImplementation(() => {
        throw new Error('the disk is full');
      });
      found();
      expect(() => vi.advanceTimersByTime(250), 'a throw in this timer would end the process').not.toThrow();
      expect(told).toEqual(refreshed);
      failing.mockRestore();
      stop();
    });

    it('starts over once its packs have ended when another process replaced the data, instead of refreshing', async () => {
      const { engine, packs, found, told, stop } = running();
      vi.spyOn(engine.admin, 'replacedElsewhere').mockImplementation(() => 1);
      vi.spyOn(engine.admin, 'adoptReplacement').mockImplementation((epoch) => told.push(`adopted ${epoch}`) > 0);
      packs.registerPack(testPack({ id: 'ending-pack', onShutdown: endingLate(() => told.push('a pack ended')) }));
      found();
      // The end of the burst, and then of the pack
      await vi.advanceTimersByTimeAsync(300);
      expect(told).toEqual(['a pack ended', 'adopted 1', 'host/bus DATA_REPLACED']);
      vi.restoreAllMocks();
      stop();
    });

    it('starts over when only the run history was replaced, as a reset stopped part way leaves it', async () => {
      const { runHistoryEngine, found, told, stop } = running();
      vi.spyOn(runHistoryEngine.admin, 'replacedElsewhere').mockImplementation(() => 1);
      const adopted = vi.spyOn(runHistoryEngine.admin, 'adoptReplacement').mockImplementation(() => true);
      found();
      await vi.advanceTimersByTimeAsync(250);
      expect(adopted).toHaveBeenCalledWith(1);
      expect(told).toContain('host/bus DATA_REPLACED');
      vi.restoreAllMocks();
      stop();
    });

    it('leaves the writes refused when another replacement lands while it starts over, for the next to try again', async () => {
      const { engine, found, stop } = running();
      vi.spyOn(engine.admin, 'replacedElsewhere').mockImplementation(() => 1);
      vi.spyOn(engine.admin, 'adoptReplacement').mockImplementation(() => false);
      const started = vi.spyOn(engine.admin, 'changedElsewhere');
      found();
      await vi.advanceTimersByTimeAsync(250);
      expect(started, 'no refresh over data it never adopted').not.toHaveBeenCalled();
      vi.restoreAllMocks();
      stop();
    });

    it('still runs when the database cannot hear of other processes', () => {
      const data = newData();
      vi.spyOn(data.engine.admin, 'onFoundElsewhere').mockImplementation(() => {
        throw new Error('no loopback here');
      });
      const { runHistory } = blockedHistory();
      expect(() =>
        createHostRuntime({
          runHistory,
          data,
          transport: { rootEvents: testRootEvents },
          appVersion: '1.2.3',
          packs: createPackRegistry(),
          stopPack,
          endWork,
        }),
      ).not.toThrow();
      vi.restoreAllMocks();
    });
  });

  it('refuses overlapping resets and imports before either can touch the store', async () => {
    const { runHistory, reset, finish } = blockedHistory();
    const data = newData();
    const { engine } = data;
    // The app's database is emptied through the engine reading it, so the engine's watches hear of it
    const clear = vi.spyOn(engine.admin, 'clear').mockImplementation(() => {});
    const runtime = createHostRuntime({
      runHistory,
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs: createPackRegistry(),
      stopPack,
      endWork,
    });
    // Each started while the first is under way, which it is until its promise settles
    const first = runtime.services.appData.reset();
    const second = runtime.services.appData.reset();
    const importing = runtime.services.appData.importBackup('/not-a-backup');
    try {
      await expect(second).rejects.toThrow('already being replaced');
      await expect(importing).rejects.toThrow('already being replaced');
      // Refused as busy, which is what tells a caller nothing was touched
      await expect(second).rejects.toBeInstanceOf(AppDataBusyError);
    } finally {
      finish();
      await first;
    }
    expect(reset).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    order.length = 0;
  });

  it('excludes pack operations while app data is replaced, and refuses to replace it under one', async () => {
    const { runHistory, finish } = blockedHistory();
    const data = newData();
    const { engine } = data;
    const clear = vi.spyOn(engine.admin, 'clear').mockImplementation(() => {});
    const packs = createPackRegistry();
    const runtime = createHostRuntime({
      runHistory,
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    const resetting = runtime.services.appData.reset();
    try {
      using free = packs.claimPackOperation('any-pack');
      expect(free).toBeNull();
    } finally {
      finish();
      await resetting;
    }
    {
      using claim = packs.claimPackOperation('any-pack');
      expect(claim).not.toBeNull();
      const refused = runtime.services.appData.reset();
      await expect(refused).rejects.toThrow('A pack is being installed or changed');
      await expect(refused).rejects.toBeInstanceOf(AppDataBusyError);
      expect(clear).toHaveBeenCalledOnce();
    }
    order.length = 0;
  });

  it('keeps settings and onboarding in the data it was given when other data is bound', () => {
    const [firstData, secondData] = [newData(), newData()];
    const runtime = (data: ReturnType<typeof newData>) =>
      createHostRuntime({
        runHistory: _openTestRunHistory(),
        data,
        transport: { rootEvents: testRootEvents },
        appVersion: '1.2.3',
        packs: createPackRegistry(),
        stopPack,
        endWork,
      });
    const first = runtime(firstData);
    const second = runtime(secondData);
    const previous = _bindEars(secondData.ears);
    try {
      firstData.ears.transact(() => first.services.settings.set({ kind: 'app' }, ['personal', 'name'], 'First'));
      secondData.ears.transact(() => second.services.settings.set({ kind: 'app' }, ['personal', 'name'], 'Second'));
      expect(first.services.settings.getAll().app.personal.name).toBe('First');
      expect(second.services.settings.getAll().app.personal.name).toBe('Second');
      first.services.onboarding.complete();
      expect(first.services.onboarding.isComplete()).toBe(true);
      expect(second.services.onboarding.isComplete()).toBe(false);
    } finally {
      _bindEars(previous);
    }
  });

  it('holds the bus, version, data, registered packs and host services', () => {
    // The services reach the store only when called
    const data = newData();
    const packs = createPackRegistry();
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    // What log redaction masks: the host's own check over the values its secrets store has handled
    expect(runtime.redaction).toBe(secretRedaction);
    expect(runtime.transport.rootEvents).toBe(testRootEvents);
    expect(runtime.appVersion).toBe('1.2.3');
    expect(runtime.ears).toBe(data.ears);
    expect(runtime.packs).toBe(packs);
    expect(Object.keys(runtime.services).sort()).toEqual([
      'appData',
      'inference',
      'onboarding',
      'runHistory',
      'secrets',
      'settings',
      'terminal',
    ]);
    expect(runtime.services.inference).toBe(inference);
    expect(runtime.services.secrets).toBe(secrets);
    expect(Object.keys(runtime.services.onboarding).sort()).toEqual(['complete', 'isComplete']);
    expect(Object.keys(runtime.services.appData).sort()).toEqual(['exportBackup', 'importBackup', 'inspectBackup', 'reset']);

    const service = { ping: () => 'pong' };
    packs.registerPack(testPack({ id: 'runtime-pack', features: { memos: { system: state()({}), services: { memoService: service } } } }));
    expect(runtime.packs.getRegisteredServices().memoService).toBe(service);
    expect(runtime.packs.systemIds()).toContain('runtime-pack/memos');
  });

  it('offers counting the calls to both databases only when asked, each counting its own', () => {
    const base = {
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs: createPackRegistry(),
      stopPack,
      endWork,
    };
    expect(createHostRuntime({ ...base, data: newData(), runHistory: _openTestRunHistory() }).diagnostics).toBeUndefined();

    const data = newData();
    const runHistory = _openTestRunHistory();
    const calls = createHostRuntime({ ...base, data, runHistory, countCalls: true }).diagnostics!.calls;
    calls.start();
    data.ears.query.of('Memo').ids();
    runHistory.ears.query.allEntities().ids();
    runHistory.ears.query.allEntities().ids();
    const report = calls.stop();
    expect(report.app.totals.read.calls).toBe(1);
    expect(report.runHistory.totals.read.calls).toBe(2);
    expect(calls.report()).toEqual(report);
  });

  it('stops the packs, empties the stores and keys, then starts the packs as a boot does', async () => {
    const data = newData();
    const { engine, ears } = data;
    const clear = engine.admin.clear;
    vi.spyOn(engine.admin, 'clear').mockImplementation(() => {
      order.push('store reset');
      clear();
    });
    const id = ears.create('Memo', { title: 'kept?' });
    const packs = createPackRegistry();
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    secretsStore.add('openai', 'Work', 'sk-proj-resetspec1234567890');
    const media = _getMediaPath();
    fs.mkdirSync(path.join(media, 'Memo-1'), { recursive: true });
    fs.writeFileSync(path.join(media, 'Memo-1', 'picture.png'), 'png');
    // A pack that holds something open from its onInit to its onShutdown, and one that says neither
    packs.registerPack(
      installed({
        id: 'reset-pack',
        onInit: () => {
          order.push(`onInit (${secretsStore.list().length} keys)`);
          fs.mkdirSync(path.join(media, 'Welcome'), { recursive: true });
        },
        onShutdown: endingLate(() => order.push('onShutdown')),
      }),
    );
    packs.registerPack(installed({ id: 'plain-pack' }));
    await runtime.services.appData.reset();
    expect(order).toEqual([
      'work ended',
      'onShutdown',
      'store reset',
      'onInit (0 keys)',
      'migrations',
      'pack migrations (reset-pack,plain-pack)',
      'pack content (reset-pack,plain-pack)',
    ]);
    expect(ears.get(id)).toBeNull();
    expect(fs.readdirSync(media), 'only what the packs brought as they started').toEqual(['Welcome']);
  });

  it('stops a pack of which a migration failed over the emptied data, before any content is written', async () => {
    const data = newData();
    const packs = createPackRegistry();
    for (const id of ['failing-pack', 'other-pack']) packs.registerPack(installed({ id }));
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack: async (packId, problem) => {
        await stopPack(packId, problem);
        packs.unregisterPack(packId);
      },
      endWork,
    });
    packMigrations.failed = [{ packId: 'failing-pack', problem: 'its migration failed' }];
    order.length = 0;
    try {
      await runtime.services.appData.reset();
    } finally {
      packMigrations.failed = [];
    }
    expect(order).toEqual([
      'work ended',
      'migrations',
      'pack migrations (failing-pack,other-pack)',
      'stopped failing-pack, since its migration failed',
      'pack content (other-pack)',
    ]);
  });

  it('empties nothing when the media cannot be removed, and leaves the packs running', async () => {
    const data = newData();
    const { ears } = data;
    const id = ears.create('Memo');
    const packs = createPackRegistry();
    const stopped = vi.fn();
    packs.registerPack(testPack({ id: 'reset-pack', onShutdown: stopped }));
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    vi.mocked(removing).mockRejectedValueOnce(new Error('EBUSY: resource busy or locked'));
    await expect(runtime.services.appData.reset()).rejects.toThrow('EBUSY');
    expect(ears.query.of('Memo').ids()).toEqual([id]);
    expect(stopped).not.toHaveBeenCalled();
  });

  it('backs up and replaces the data one after the other, never at once', async () => {
    const data = newData();
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs: createPackRegistry(),
      stopPack,
      endWork,
    });
    const { appData } = runtime.services;
    const folder = fs.mkdtempSync(path.join(dataDir, 'backups-'));
    const busy = { status: 'rejected', reason: expect.any(AppDataBusyError) };
    bindHost(runtime);
    try {
      // The others started while the first is under way, which it is until its promise settles
      const [backup, ...meanwhile] = await Promise.allSettled([
        appData.exportBackup(folder, { name: 'first' }),
        appData.exportBackup(folder, { name: 'second' }),
        appData.importBackup(folder),
        appData.reset(),
      ]);
      expect(backup).toEqual({ status: 'fulfilled', value: path.join(folder, 'first') });
      expect(meanwhile).toEqual([busy, busy, busy]);

      const restored = await Promise.allSettled([
        appData.importBackup(path.join(folder, 'first')),
        appData.exportBackup(folder, { name: 'second' }),
      ]);
      expect(restored).toEqual([{ status: 'fulfilled', value: expect.anything() }, busy]);
      expect(fs.readdirSync(folder)).toEqual(['first']);
    } finally {
      unbindHost();
      order.length = 0;
    }
  });

  it('catches a projection up as no part of what wrote, which may have ended before that is through', async () => {
    const data = _openTestDatabase({ entityTypes: ['Memo', 'Copy'], rowRules: HOST_ENTITIES });
    const { ears } = data;
    const packs = createPackRegistry();
    const runtime = createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    const work = new AsyncLocalStorage<{ needsUnits: boolean; isOver: boolean }>();
    const unregister = _registerWritingWork(() => work.getStore());
    const copyOf = (id: string) => id.replace('Memo', 'Copy') as EARS.EntityId;
    const copies = {
      from: ['Memo'],
      apply: (ids: readonly string[]) => ids.forEach((id) => ears.upsert('Copy', { id: copyOf(id) })),
      // The first run of all, which the write below leaves to a catch-up, begins with this
      reset: () => ears.query.of('Copy').ids().forEach(ears.destroy),
    };
    bindHost(runtime);
    try {
      const before = ears.transact(() => ears.create('Memo', {}));
      packs.registerPack(
        testPack({ id: 'copying-pack', features: { memos: { entities: { Memo: entity({}) }, projections: { copies } } } }),
      );
      const writer = { needsUnits: true, isOver: false };
      const written = work.run(writer, () => ears.transact(() => ears.create('Memo', {})));
      // The catch-up that the write asked for has begun, and is at its first chunk
      await Promise.resolve();
      writer.isOver = true;
      await runtime.catchUpProjections();
      expect(ears.query.of('Copy').ids().toSorted()).toEqual([before, written].map(copyOf).toSorted());
    } finally {
      unbindHost();
      unregister();
    }
  });

  it('refuses settings that are none, whoever writes the row', () => {
    const data = newData();
    const { ears } = data;
    const packs = createPackRegistry();
    createHostRuntime({
      runHistory: _openTestRunHistory(),
      data,
      transport: { rootEvents: testRootEvents },
      appVersion: '1.2.3',
      packs,
      stopPack,
      endWork,
    });
    expect(() => {
      ears.transact(() => ears.upsert('Settings', { id: 'Settings-app' as EARS.EntityId, data: 'not settings' }));
    }).toThrow(/JSON object/i);
    expect(ears.get('Settings-app' as EARS.EntityId)).toBeNull();

    ears.transact(() => ears.upsert('Settings', { id: 'Settings-app' as EARS.EntityId, data: { app: { personal: { name: 'Ada' } } } }));
    expect(ears.getField('Settings-app' as EARS.EntityId, 'data')).toEqual({ app: { personal: { name: 'Ada' } } });
  });
});

describe('startPacks', () => {
  it("runs no pack migration or apply when the app's migrations failed", async () => {
    order.length = 0;
    appMigrations.succeed = false;
    const packs = createPackRegistry();
    packs.registerPack(installed({ id: 'late-pack' }));
    try {
      await startPacks(packs, stopPack);
    } finally {
      appMigrations.succeed = true;
    }
    expect(order).toEqual(['migrations']);
  });
});
