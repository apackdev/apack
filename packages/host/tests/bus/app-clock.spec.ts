// The systems' waits run on the clock the app gives its bus, which stops counting while the computer sleeps.
import { testPack } from '@apackdev/host/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
startTestRuntime({ packs: registry });

const waits: { ms: number; run: () => void }[] = [];
let woke = 0;
let bus: BackendBus;

beforeEach(() => {
  waits.length = 0;
  woke = 0;
  const waiting = state<{}, { type: 'NEVER' }>()({
    on: { NEVER: () => {} },
    run: async (scope) => {
      await scope.sleep(30_000);
      woke += 1;
    },
    failed: () => {},
  });
  registry.registerPack(testPack({ id: 'wait-pack', features: { feature: { system: waiting } } }));
  bus = createAppBus(registry, {
    clock: {
      now: () => 0,
      after: (ms, run) => {
        waits.push({ ms, run });
        return () => {};
      },
    },
  }).start();
});
afterEach(() => {
  bus.stop();
  registry.unregisterPack('wait-pack');
});

it("waits on the app's clock and no other", async () => {
  expect(waits.map((wait) => wait.ms)).toEqual([30_000]);
  expect(woke).toBe(0);

  waits[0].run();
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  expect(woke).toBe(1);
});
