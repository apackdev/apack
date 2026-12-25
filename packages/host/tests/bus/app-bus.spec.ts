// The app's bus on the SDK's bound root event bus (the test host's here): a connecting client reaches the
// registered systems, except those of a loaded pack with frontend code, which wait for the client to load it.
import { testPack } from '@apackdev/host/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { startTestRuntime, testRootEvents } from '@apackdev/sdk/testing';
import type { Message } from '@apackdev/sdk/events';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { appState, HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { hostPack } from '../../src/features/registration.ts';
import { PACK_LAYOUT } from '../../src/packs/layout.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
const { registerPack, unregisterPack } = registry;
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });
// The app's state, which the application surface's CLIENT_CONNECTED reports
appState.update({ hasOnboarded: true });

const received: string[] = [];

/** A system that records each CLIENT_CONNECTED it receives */
function recorder(label: string) {
  return state<{}, { type: 'CLIENT_CONNECTED' }>()({
    on: {
      CLIENT_CONNECTED: () => {
        received.push(label);
      },
    },
  });
}

/** A system that adds to `pings` at each PING */
const pinged = (pings: string[]) =>
  state<{}, { type: 'PING' }>()({
    on: {
      PING: () => {
        pings.push('ping');
      },
    },
  });

const surface = { label: 'Feature', icon: 'File', page: './page.vue' } as const;

function registerRecorderPack(id: string) {
  registerPack(testPack({ id, features: { feature: { system: recorder(id) } } }));
}

let bus: BackendBus;
const outgoing: Message[] = [];
let stopOutgoing: () => void;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  received.length = 0;
  outgoing.length = 0;
  stopOutgoing = testRootEvents.onOutgoing((event) => {
    outgoing.push(event);
  });
  // The app's own surfaces, as the API registers them: the application surface gets the shell's state
  registerPack(hostPack());
  registerRecorderPack('local-pack');
  // A pack whose build has code for the window
  registry.registerPack({
    ...testPack({ id: 'fe-pack', features: { feature: { system: recorder('fe-pack') } } }),
    dir: 'packs/fe-pack',
    build: { revision: 'a'.repeat(64), files: { [PACK_LAYOUT.feEntry]: 'b'.repeat(64) } },
  });
  bus = createAppBus(registry).start();
});

afterEach(() => {
  bus.stop();
  stopOutgoing();
  for (const id of ['local-pack', 'fe-pack']) unregisterPack(id);
  unregisterPack('host');
});

describe('createAppBus', () => {
  // The window opens with the shell's state: which surfaces' tabs show and the surface the user last had open
  it("tells the application surface, on each connection, the tabs' visibility and the surface last open", async () => {
    appState.update({ surfaceVisibility: { 'local-pack/feature': false }, lastActiveSurface: 'local-pack/feature' });

    testRootEvents.emitConnected();
    await flush();

    expect(outgoing).toContainEqual({
      to: 'host/application',
      event: {
        type: 'CLIENT_CONNECTED',
        hasOnboarded: true,
        surfaceVisibility: { 'host/developer': false, 'local-pack/feature': false },
        lastActiveSurface: 'local-pack/feature',
      },
    });
  });

  it("reaches the registered systems when a client connects, and a frontend pack's once the client loaded it", async () => {
    testRootEvents.emitConnected();
    await flush();
    expect(received).toEqual(['local-pack']);
    expect(outgoing).toContainEqual({
      to: 'host/application',
      event: expect.objectContaining({ type: 'CLIENT_CONNECTED', hasOnboarded: true }),
    });

    bus.send({ type: 'PACK_CLIENT_CONNECTED', packId: 'fe-pack' });
    await flush();
    expect(received).toEqual(['local-pack', 'fe-pack']);
  });

  it('routes a client event to the system it names', async () => {
    const pings: string[] = [];
    registerPack(testPack({ id: 'ping-pack', features: { feature: { system: pinged(pings), surface } } }));
    try {
      bus.stop();
      bus = createAppBus(registry).start();
      testRootEvents.emitConnected();
      testRootEvents.emitSystemSend({ to: 'ping-pack/feature', event: { type: 'PING' } });
      await flush();
      expect(pings).toEqual(['ping']);
    } finally {
      unregisterPack('ping-pack');
    }
  });

  it('routes events to systems before any client connects, and holds back sends to surfaces until one does', async () => {
    const pings: string[] = [];
    registerPack(testPack({ id: 'ping-pack', features: { feature: { system: pinged(pings), surface } } }));
    try {
      bus.stop();
      bus = createAppBus(registry).start();
      // A schedule tick or a `fire` step at boot, with no window open yet
      testRootEvents.emitSystemSend({ to: 'ping-pack/feature', event: { type: 'PING' } });
      testRootEvents.emitSurfaceSend({ to: 'ping-pack/feature', event: { type: 'EARLY' } });
      await flush();
      expect(pings).toEqual(['ping']);
      expect(outgoing).toEqual([]);

      testRootEvents.emitConnected();
      testRootEvents.emitSurfaceSend({ to: 'ping-pack/feature', event: { type: 'LATE' } });
      await flush();
      expect(outgoing.map(({ event }) => event.type)).toContain('LATE');
      expect(outgoing.map(({ event }) => event.type)).not.toContain('EARLY');
    } finally {
      unregisterPack('ping-pack');
    }
  });
});
