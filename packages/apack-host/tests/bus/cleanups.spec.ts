// A cleanup that has more to do than it can at once returns a promise of its end, and stopping the bus answers with when
// all of them have ended.
import { state } from '@apackdev/state';
import { testPack } from '@apackdev/host/testing';
import { startTestRuntime, takeSystemErrors } from '@apackdev/sdk/testing';
import { afterEach, expect, it } from 'vitest';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus } from '../../src/bus/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

type Leave = { type: 'LEAVE' };
const WORKER = 'memo/worker';

const registry = createPackRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });
afterEach(() => {
  registry.unregisterPack('memo');
  expect(takeSystemErrors()).toEqual([]);
});

/** A bus running one system, made of what a `setup` returns that is still at its cleanup until it is told to `finish` */
function startWorker(machineOf: (setup: (what: string) => () => () => Promise<void>) => object) {
  const said: string[] = [];
  const ends = new Map<string, PromiseWithResolvers<void>>();
  const machine = machineOf((what) => () => async () => {
    const end = Promise.withResolvers<void>();
    ends.set(what, end);
    await end.promise;
    said.push(`${what} ended`);
  });
  registry.registerPack(testPack({ id: 'memo', features: { worker: { system: machine as never } } }));
  const bus = createAppBus(registry).start();
  return {
    bus,
    said,
    begun: () => [...ends.keys()],
    /** Has a cleanup end, and gives whatever waits for it time to go on */
    async finish(what: string) {
      ends.get(what)!.resolve();
      await new Promise((resolve) => setImmediate(resolve));
    },
    stop: () => bus.stop().then(() => said.push('the bus stopped')),
  };
}

it('has stopped once every cleanup has ended, whichever state of a system it is of', async () => {
  const { said, begun, finish, stop } = startWorker((setup) => {
    const helper = state<{}, Leave>()({ setup: setup('its helper') });
    return state<{ starts: { helper: typeof helper }; states: { working: {} } }, Leave>()({
      setup: setup('the system'),
      starts: () => ({ helper }),
      initial: 'working',
      states: { working: { setup: setup('the state it is in') } },
    });
  });

  const stopped = stop();
  expect(begun().toSorted()).toEqual(['its helper', 'the state it is in', 'the system']);
  await finish('the system');
  await finish('the state it is in');
  await finish('its helper');
  await stopped;

  expect(said).toEqual(['the system ended', 'the state it is in ended', 'its helper ended', 'the bus stopped']);
});

it('waits for one of a state that was left before, and of a system that was stopped before', async () => {
  const { bus, said, begun, finish, stop } = startWorker((setup) =>
    state<{ states: { working: {}; resting: {} } }, Leave>()({
      setup: setup('the system'),
      initial: 'working',
      states: { working: { setup: setup('its work'), on: { LEAVE: () => ({ at: 'resting' }) } }, resting: {} },
    }),
  );
  bus.getSystem(WORKER)!.send({ type: 'LEAVE' });
  expect(begun()).toEqual(['its work']);
  bus.send({ type: 'TEARDOWN_PACK', packId: 'memo', systemIds: [WORKER] });
  expect(begun()).toEqual(['its work', 'the system']);

  const stopped = stop();
  await finish('its work');
  await finish('the system');
  await stopped;

  expect(said).toEqual(['its work ended', 'the system ended', 'the bus stopped']);
});

it('has stopped though a cleanup failed, which is reported', async () => {
  const { bus } = startWorker(() =>
    state<{}, Leave>()({
      setup: () => async () => {
        await new Promise((resolve) => setImmediate(resolve));
        throw new Error('the disk is full');
      },
    }),
  );

  await bus.stop();

  expect(takeSystemErrors()).toEqual([expect.objectContaining({ source: WORKER, message: expect.stringContaining('the disk is full') })]);
});
