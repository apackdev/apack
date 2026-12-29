// Systems send their startup data on CLIENT_CONNECTED. The bus sends it on every client connection, and to
// an activated pack's systems, except to external packs with frontend code: a client loads it after
// connecting (or after the activation) and asks for each pack once it tried, whatever that loaded. A
// reloaded pack's restarted systems get it too.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPackRegistry, PACK_LAYOUT, type LoadedPack } from '@apackdev/host/packs';
import { testPack } from '@apackdev/host/testing';
import { state, type AnyState } from '@apackdev/state';
import type { Message } from '@apackdev/sdk/events';
import { _openTestRunHistory } from '@apackdev/sdk/testing';

vi.mock('@apackdev/host/app-state', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/app-state')>()),
  appState: { get: () => ({ hasOnboarded: true }) },
}));

const registry = createPackRegistry();
const { registerPack, unregisterPack } = registry;
const { createAppBus, createBus } = await import('@apackdev/host/bus');
type BackendBus = import('@apackdev/host/bus').BackendBus;
const { rootEvents } = await import('../../src/transport/emitter.ts');

// The app's bus on the api's transport, as src/runtime/index.ts binds it (the services reach the store only when called)
const { bindHost } = await import('@apackdev/sdk/runtime');
const { createHostRuntime } = await import('@apackdev/host/services');
const { HOST_ENTITIES } = await import('@apackdev/host/app-state');
const { _openTestDatabase } = await import('@apackdev/sdk/testing');
const { untypedBroadcast } = await import('@apackdev/sdk/events');
bindHost(
  createHostRuntime({
    runHistory: _openTestRunHistory(),
    data: _openTestDatabase({ rowRules: HOST_ENTITIES }),
    transport: { rootEvents },
    appVersion: '1.0.0',
    packs: registry,
    stopPack: async () => {},
    endWork: async () => {},
  }),
);

const received: string[] = [];

/** A system that records each CLIENT_CONNECTED it receives, and each pack content it's told about */
function recorder(label: string) {
  return state<{}, { type: 'CLIENT_CONNECTED' } | { type: 'PACK_CHANGED'; packId: string }>()({
    on: {
      CLIENT_CONNECTED: () => {
        received.push(label);
      },
      PACK_CHANGED: (event) => {
        received.push(`${label}: changed ${event.packId}`);
      },
    },
  });
}

/** A pack that comes with the program, whose frontend a window has from the start */
const packOf = (id: string, systems: Record<string, AnyState>) =>
  testPack({ id, features: Object.fromEntries(Object.entries(systems).map(([feature, system]) => [feature, { system }])) });
const pack = (id: string, label = id) => packOf(id, { feature: recorder(label) });

/** The pack as one that is installed: `file` is what its build has beside its backend */
const installed = (loaded: LoadedPack, file: string = PACK_LAYOUT.feEntry): LoadedPack => ({
  ...loaded,
  dir: `packs/${loaded.manifest.id}`,
  build: { revision: 'a'.repeat(64), files: { [file]: 'b'.repeat(64) } },
});

let bus: BackendBus;
/** A window has loaded the pack's frontend, which the packs feature tells the bus */
const clientReady = (packId: string) => bus.send({ type: 'PACK_CLIENT_CONNECTED', packId });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  received.length = 0;
  registerPack(pack('first-pack'));
  bus = createAppBus(registry).start();
});

afterEach(() => {
  bus.stop();
  for (const id of ['first-pack', 'second-pack', 'external-pack', 'notes-pack']) {
    try {
      unregisterPack(id);
    } catch {
      /* not registered */
    }
  }
});

describe('CLIENT_CONNECTED on the bus', () => {
  it("reaches only a pack's systems when a client has loaded that pack's frontend", async () => {
    rootEvents.emitConnected();
    registerPack(installed(pack('second-pack')));
    bus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds: ['second-pack/feature'] });
    await flush();
    received.length = 0;

    clientReady('second-pack');
    await flush();
    expect(received).toEqual(['second-pack']);

    clientReady('first-pack');
    await flush();
    expect(received).toEqual(['second-pack', 'first-pack']);
  });

  it("reaches an activated pack's systems once, when a client has loaded its frontend", async () => {
    rootEvents.emitConnected();
    await flush();
    received.length = 0;
    registerPack(installed(pack('second-pack')));
    bus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds: ['second-pack/feature'] });
    await flush();
    expect(received).toEqual([]);

    clientReady('second-pack');
    await flush();
    expect(received).toEqual(['second-pack']);
  });

  it("reaches an activated pack without frontend code once, when it's activated", async () => {
    rootEvents.emitConnected();
    await flush();
    received.length = 0;
    registerPack(installed(pack('second-pack'), PACK_LAYOUT.feStyles));
    bus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds: ['second-pack/feature'] });
    await flush();
    expect(received).toEqual(['second-pack']);
  });

  it('holds back every system of a pack with frontend code until a client tried loading it', async () => {
    bus.stop();
    registerPack(installed(packOf('external-pack', { feature: recorder('with surface'), background: recorder('without surface') })));
    registerPack(installed(pack('second-pack')));
    bus = createAppBus(registry).start();

    rootEvents.emitConnected();
    await flush();
    expect(received).toEqual(['first-pack']);

    // A client announces a pack whatever its frontend load added: surfaces, none, or nothing as it failed
    clientReady('external-pack');
    clientReady('second-pack');
    await flush();
    expect(received).toEqual(['first-pack', 'with surface', 'without surface', 'second-pack']);
  });

  it('reaches the new systems of a reloaded pack, not the stopped ones', async () => {
    rootEvents.emitConnected();
    await flush();
    received.length = 0;
    unregisterPack('first-pack');
    registerPack(pack('first-pack', 'first-pack (reloaded)'));
    bus.send({ type: 'RELOAD_PACK', packId: 'first-pack', systemIds: ['first-pack/feature'] });
    await flush();
    expect(received).toEqual(['first-pack (reloaded)']);
  });

  it('reaches only the running systems of a reloaded pack that dropped a feature', async () => {
    unregisterPack('first-pack');
    registerPack(packOf('first-pack', { feature: recorder('feature'), dropped: recorder('dropped') }));
    bus.stop();
    bus = createAppBus(registry).start();
    rootEvents.emitConnected();
    await flush();
    received.length = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    unregisterPack('first-pack');
    registerPack(pack('first-pack', 'feature (reloaded)'));
    bus.send({ type: 'RELOAD_PACK', packId: 'first-pack', systemIds: ['first-pack/feature', 'first-pack/dropped'] });
    await flush();

    expect(received).toEqual(['feature (reloaded)']);
    expect(bus.getSystem('first-pack/dropped')).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

// untypedBroadcast goes through the bus, as a system's emit does: nothing reaches a client before one connects
describe('untypedBroadcast on the bus', () => {
  beforeEach(() => {
    registerPack(
      testPack({ id: 'notes-pack', features: { notes: { surface: { label: 'Notes', icon: 'Notebook', page: './page.vue' } } } }),
    );
  });

  it('reaches clients only once one has connected', async () => {
    const outgoing: Message[] = [];
    const stop = rootEvents.onOutgoing((message) => {
      outgoing.push(message);
    });
    try {
      untypedBroadcast('notes-pack/notes', { type: 'BEFORE_CONNECT' });
      await flush();
      expect(outgoing).toEqual([]);

      rootEvents.emitConnected();
      await flush();
      untypedBroadcast('notes-pack/notes', { type: 'AFTER_CONNECT' });
      await flush();
      expect(outgoing.filter(({ event }) => event.type !== 'CLIENT_CONNECTED' && event.type !== 'SYSTEM_ERROR')).toEqual([
        { to: 'notes-pack/notes', event: { type: 'AFTER_CONNECT' } },
      ]);
    } finally {
      stop();
    }
  });
});

describe('a bus given a subset of the registered systems', () => {
  let subsetBus: BackendBus;
  let connect: () => void;
  let packConnect: (packId: string) => void;

  beforeEach(() => {
    registerPack(packOf('second-pack', { feature: recorder('second-pack'), outside: recorder('outside') }));
    const subset = new Map([['second-pack/feature', recorder('second-pack')]]);
    bus.stop();
    subsetBus = createBus({
      registry,
      systems: () => subset,
      onOutgoing: () => {},
      listen: ({ send }) => {
        connect = () => send({ type: 'CLIENT_CONNECTED' });
        packConnect = (packId) => send({ type: 'PACK_CLIENT_CONNECTED', packId });
        return () => {};
      },
    }).start();
    connect();
    received.length = 0;
  });

  afterEach(() => subsetBus.stop());

  it("sends a pack's CLIENT_CONNECTED only to the pack's systems it runs", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    packConnect('second-pack');
    await flush();
    expect(received).toEqual(['second-pack']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('activates and reloads only the systems it runs', async () => {
    subsetBus.send({ type: 'RELOAD_PACK', packId: 'second-pack', systemIds: ['second-pack/feature', 'second-pack/outside'] });
    await flush();
    expect(received).toEqual(['second-pack']);
    expect(subsetBus.getSystem('second-pack/outside')).toBeUndefined();

    subsetBus.send({ type: 'TEARDOWN_PACK', systemIds: ['second-pack/feature'] });
    subsetBus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds: ['second-pack/feature', 'second-pack/outside'] });
    await flush();
    expect(subsetBus.getSystem('second-pack/feature')).toBeDefined();
    expect(subsetBus.getSystem('second-pack/outside')).toBeUndefined();
  });
});

// A pack installed, updated or rebuilt while the app runs writes its content then; systems already running may have read
// what it changes, so the bus tells them all
describe('PACK_CHANGED on the bus', () => {
  it('reaches every running system, whichever pack changed', async () => {
    registerPack(pack('second-pack'));
    bus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds: ['second-pack/feature'] });
    rootEvents.emitConnected();
    await flush();
    received.length = 0;

    bus.send({ type: 'PACK_CHANGED', packId: 'second-pack' });
    await flush();

    expect(received).toEqual(['first-pack: changed second-pack', 'second-pack: changed second-pack']);
  });

  it("reaches the systems of a pack changed before any client connected, without a warning for one that isn't running", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerPack(pack('second-pack'));

    bus.send({ type: 'PACK_CHANGED', packId: 'second-pack' });
    await flush();

    expect(received).toEqual(['first-pack: changed second-pack']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

// A pack can be installed, uninstalled or rebuilt before a client ever connects: `apack pack dev` against a
// running backend, or a headless boot. The bus has to act on those either way.
describe('pack lifecycle before a client connects', () => {
  const systemIds = ['second-pack/feature'];
  const isRunning = (systemId: string) => bus.getSystem(systemId) !== undefined;

  it('starts an activated pack’s systems, and sends their startup data once a client connects', async () => {
    registerPack(pack('second-pack'));

    bus.send({ type: 'ACTIVATE_PACK', packId: 'second-pack', systemIds });
    await flush();
    expect(isRunning('second-pack/feature'), 'the activated pack’s system is running').toBe(true);
    // No client yet, so nothing has been told to send startup data
    expect(received).toEqual([]);

    rootEvents.emitConnected();
    await flush();
    expect(received).toEqual(['first-pack', 'second-pack']);
  });

  it('stops a torn-down pack’s systems', async () => {
    // first-pack's system is spawned when the bus starts, so it is genuinely running to begin with
    expect(isRunning('first-pack/feature')).toBe(true);

    bus.send({ type: 'TEARDOWN_PACK', systemIds: ['first-pack/feature'] });
    await flush();
    expect(isRunning('first-pack/feature')).toBe(false);
  });

  it('restarts a reloaded pack’s systems', async () => {
    const before = bus.getSystem('first-pack/feature');
    expect(before).toBeDefined();

    bus.send({ type: 'RELOAD_PACK', packId: 'first-pack', systemIds: ['first-pack/feature'] });
    await flush();
    // A fresh system handle under the same id, not the one that was already running
    const after = bus.getSystem('first-pack/feature');
    expect(after, 'the reloaded pack’s system is running again').toBeDefined();
    expect(after, 'it is a fresh handle, so the pack really was restarted').not.toBe(before);
    // Still no client: the fresh systems get their startup data from the first connection
    expect(received).toEqual([]);

    rootEvents.emitConnected();
    await flush();
    expect(received).toEqual(['first-pack']);
  });
});

it('waits for frontend readiness before requesting state from a reloaded frontend-bearing pack', async () => {
  const publishing = (label: string) => {
    const system = state<{}, { type: 'CLIENT_CONNECTED' } | { type: 'SEND_STATE' } | { type: 'PACK_CHANGED' }>()({
      on: {
        CLIENT_CONNECTED: () => {
          received.push(`${label}: connected`);
        },
        SEND_STATE: () => {
          received.push(`${label}: state`);
        },
        PACK_CHANGED: () => {
          received.push(`${label}: changed`);
        },
      },
    });
    return installed(packOf('first-pack', { feature: system }));
  };
  unregisterPack('first-pack');
  registerPack(publishing('initial'));
  bus.stop();
  bus = createAppBus(registry).start();
  rootEvents.emitConnected();
  await flush();
  expect(received).toEqual([]);
  clientReady('first-pack');
  await flush();
  expect(received).toEqual(['initial: connected', 'initial: state']);
  received.length = 0;
  unregisterPack('first-pack');
  registerPack(publishing('replacement'));
  bus.send({ type: 'RELOAD_PACK', packId: 'first-pack', systemIds: ['first-pack/feature'] });
  bus.send({ type: 'PACK_CHANGED', packId: 'first-pack' });
  bus.send({ type: 'DATA_REPLACED', by: 'restore' });
  await flush();
  expect(received).toEqual(['replacement: changed']);
  clientReady('first-pack');
  await flush();
  expect(received).toEqual(['replacement: changed', 'replacement: connected', 'replacement: state']);
});
