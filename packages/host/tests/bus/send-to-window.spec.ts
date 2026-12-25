// What a system broadcasts is for every window, and what it sends to one is for that one alone, by its connection: the one
// the event being handled came on (`currentClient()`), which a handler keeps when it sends after it has waited.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import { currentClient, untypedBroadcast, untypedSendToWindow } from '@apackdev/sdk/events';
import { startTestRuntime, testRootEvents } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

const MEMOS = 'memo-pack/memos';

const memos = state<{}, { type: 'SHOW_ME' } | { type: 'SHOW_ME_LATER' }>()({
  on: {
    SHOW_ME: () => {
      const client = currentClient();
      if (client) untypedSendToWindow(client, MEMOS, { type: 'SHOWN' });
      untypedBroadcast(MEMOS, { type: 'SEEN' });
    },
    SHOW_ME_LATER: () => {
      const client = currentClient();
      void Promise.resolve().then(() => {
        untypedSendToWindow(client!, MEMOS, { type: 'SHOWN', serving: currentClient() ?? 'nobody' });
      });
    },
  },
});

let bus: BackendBus;
let sent: unknown[];
let stop: () => void;

beforeEach(() => {
  registry.registerPack(
    testPack({ id: 'memo-pack', features: { memos: { system: memos, surface: { label: 'Memos', icon: 'File', page: './page.vue' } } } }),
  );
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  sent = [];
  stop = testRootEvents.onOutgoing(({ to, event }, client) => {
    if (to === MEMOS) sent.push([event, client]);
  });
});

afterEach(() => {
  stop();
  bus.stop();
  registry.unregisterPack('memo-pack');
});

it('reaches the window that is served, and every window when it is broadcast', () => {
  testRootEvents.emitSystemSend({ to: MEMOS, event: { type: 'SHOW_ME' } }, 'window:2');
  expect(sent).toEqual([
    [{ type: 'SHOWN' }, 'window:2'],
    [{ type: 'SEEN' }, undefined],
  ]);
});

it('serves nobody when no window sent what is handled', () => {
  testRootEvents.emitSystemSend({ to: MEMOS, event: { type: 'SHOW_ME' } });
  expect(sent).toEqual([[{ type: 'SEEN' }, undefined]]);
});

it('still reaches that window once the handler has waited, though nothing is being served by then', async () => {
  testRootEvents.emitSystemSend({ to: MEMOS, event: { type: 'SHOW_ME_LATER' } }, 'window:2');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sent).toEqual([[{ type: 'SHOWN', serving: 'nobody' }, 'window:2']]);
});
