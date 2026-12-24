// The bus runs what packs register as systems: what each holds is read and followed from outside, what one broadcasts goes
// out once it is checked, and one pack's systems start again or stop while the rest go on. What reaches it while it handles
// something waits, and is dealt with even when that something throws or the bus stops.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forNet } from '@apackdev/state';
import { createNativePackTestRegistry } from '@apackdev/host/testing';
import type { Message } from '@apackdev/sdk/events';
import type { HostLifecycleEvents, SystemMatchesContract } from '@apackdev/sdk/framework';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createAppBus, createBus, HOST, type BackendBus, type BackendEvents } from '../../src/bus/index.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

const PACK = 'counter-pack';
const COUNTER = `${PACK}/counter`;

type CounterContract = {
  context: { count: number };
  incoming: { type: 'OPEN' } | { type: 'BUMP' } | { type: 'MISSEND' };
  outgoing: { type: 'COUNTED'; count: number };
};
interface Net {
  systems: {};
  surfaces: { 'counter-pack/counter': { events: CounterContract['outgoing'] | { type: 'UNDECLARED' } } };
  views: {};
  peers: {};
}
type CounterShape = { data: { count: number }; states: { closed: {}; open: {} } };

let exits = 0;
const counter = forNet<Net>()<CounterShape, CounterContract['incoming'] | Extract<HostLifecycleEvents, { type: 'SEND_STATE' }>>()({
  data: { count: 41 },
  initial: 'closed',
  run: ({ onExit }) => {
    onExit(() => {
      exits++;
    });
  },
  on: {
    SEND_STATE: (_event, { data, broadcast }) => broadcast('counter-pack/counter', { type: 'COUNTED', count: data.count }),
    BUMP: (_event, { data }) => ({ data: { count: data.count + 1 } }),
    MISSEND: (_event, { broadcast }) => broadcast('counter-pack/counter', { type: 'UNDECLARED' }),
  },
  states: { closed: { on: { OPEN: () => ({ at: 'open' }) } }, open: {} },
});

// Compiled, not run: a machine written for `@apackdev/state` is what the contract it implements asks for
const _matches: SystemMatchesContract<typeof counter, CounterContract> = true;
void _matches;

let bus: BackendBus;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const told = (type: string, to = COUNTER): BackendEvents => ({ type: 'INCOMING', message: { to, event: { type } } });

beforeEach(async () => {
  exits = 0;
  registry.registerPack({
    id: PACK,
    features: {
      counter: { system: { machine: counter, receives: ['OPEN', 'BUMP', 'MISSEND'] }, surface: { receives: ['COUNTED'] } },
    },
  });
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  await settle();
  takeSystemErrors();
});

afterEach(() => {
  bus.stop();
  registry.unregisterPack(PACK);
  takeSystemErrors();
});

it('reads what a system holds, and says when that changes until it is told to stop', () => {
  const running = bus.getSystem(COUNTER)!;
  const seen: unknown[] = [];
  const unsubscribe = running.subscribe(({ at, data }) => seen.push([at, data.count]));
  bus.send(told('OPEN'));
  running.send({ type: 'BUMP' });
  unsubscribe();
  bus.send(told('BUMP'));
  expect(seen).toEqual([
    ['open', 41],
    ['open', 42],
  ]);
  expect(running.read()).toMatchObject({ at: 'open', data: { count: 43 } });
});

it('sends out what a system broadcasts to a surface that declares it, and reports the rest', () => {
  const sent: Message[] = [];
  const stop = testRootEvents.onOutgoing((message) => sent.push(message));
  bus.send(told('BUMP'));
  bus.send(told('SEND_STATE'));
  bus.send(told('MISSEND'));
  stop();
  expect(sent.filter(({ to }) => to === COUNTER)).toEqual([{ to: COUNTER, event: { type: 'COUNTED', count: 42 } }]);
  expect(takeSystemErrors()).toEqual([expect.objectContaining({ operation: 'broadcast', message: expect.stringContaining('UNDECLARED') })]);
});

it('starts a pack’s systems again as new, and stops them', () => {
  bus.send(told('OPEN'));
  bus.send({ type: 'RELOAD_PACK', packId: PACK, systemIds: [COUNTER] });
  expect(exits).toBe(1);
  expect(bus.read(COUNTER)).toMatchObject({ at: 'closed', data: { count: 41 } });

  const before = bus.getSystem(COUNTER)!;
  const afterStop = vi.fn();
  bus.send({ type: 'TEARDOWN_PACK', packId: PACK, systemIds: [COUNTER], afterStop });
  expect(exits).toBe(2);
  expect(afterStop).toHaveBeenCalledOnce();
  expect([bus.getSystem(COUNTER), before.read()]).toEqual([undefined, undefined]);
});

it('says a pack’s systems have stopped even when the bus stops first', () => {
  const afterStop = vi.fn();
  const stopping = createBus({
    registry,
    onOutgoing: () => {},
    listen: () => () => {},
    onEvent: (event) => {
      if (event.type !== 'INCOMING') return;
      stopping.send({ type: 'TEARDOWN_PACK', systemIds: [COUNTER], afterStop });
      stopping.stop();
    },
  }).start();
  stopping.send(told('OPEN'));
  expect(afterStop).toHaveBeenCalledTimes(1);
  stopping.send({ type: 'TEARDOWN_PACK', systemIds: [COUNTER], afterStop });
  expect(afterStop).toHaveBeenCalledTimes(2);
});

it('handles what waited behind something that threw, and throws that once it has', () => {
  const failing = createBus({
    registry,
    onOutgoing: () => {},
    listen: () => () => {},
    onEvent: (event) => {
      if (event.type !== 'INCOMING' || event.message.event.type !== 'OPEN') return;
      failing.send(told('BUMP'));
      throw new Error('boom');
    },
  }).start();
  const onError = vi.fn();
  failing.onError(onError);
  try {
    expect(() => failing.send(told('OPEN'))).toThrow('boom');
    expect(onError).toHaveBeenCalledOnce();
    expect(failing.read(COUNTER)?.data.count).toBe(42);
  } finally {
    failing.stop();
  }
});

it('takes no order to stop or restart a pack from a message, whoever sent it', () => {
  bus.send(told('OPEN'));
  for (const type of ['TEARDOWN_PACK', 'RELOAD_PACK']) bus.send(told(type, HOST.bus));
  expect(bus.read(COUNTER)?.at, 'still the one that was opened').toBe('open');
  expect(takeSystemErrors().map(({ message }) => message)).toEqual([
    expect.stringContaining('Refused incoming event "TEARDOWN_PACK"'),
    expect.stringContaining('Refused incoming event "RELOAD_PACK"'),
  ]);
});
