// A send to a system that takes no such event is reported, not ignored in silence.
import { testPack } from '@apackdev/host/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { untypedTell, type Message } from '@apackdev/sdk/events';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

const MEMOS = 'memo-pack/memos';

/** A system that takes one event at any time, and one in a state it isn't in */
const memos = state<{ states: { closed: {}; open: {} } }, { type: 'PING' } | { type: 'CLOSE' }>()({
  initial: 'closed',
  on: { PING: () => {} },
  states: { closed: {}, open: { on: { CLOSE: () => ({ at: 'closed' }) } } },
});

let bus: BackendBus;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const reported = () =>
  takeSystemErrors()
    .filter((error) => error.operation === 'tell')
    .map((error) => error.message);

beforeEach(async () => {
  registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { system: memos } } }));
  bus = createAppBus(registry).start();
  testRootEvents.emitConnected();
  await flush();
  takeSystemErrors();
});

afterEach(() => {
  bus.stop();
  registry.unregisterPack('memo-pack');
  takeSystemErrors();
});

const send = (message: Message) => {
  bus.send({ type: 'INCOMING', message });
};

describe('a send to a system that takes no such event', () => {
  it('is reported, naming the system and the type', async () => {
    send({ to: MEMOS, event: { type: 'NOT_DECLARED' } });
    await flush();

    const [message] = reported();
    expect(message).toContain('Sent "NOT_DECLARED"');
    expect(message).toContain(`to the "${MEMOS}" system, which takes no such event in any of its states`);
  });

  it('says what to do about it', async () => {
    send({ to: MEMOS, event: { type: 'NOT_DECLARED' } });
    await flush();

    expect(reported()[0]).toContain('Handle it there, or send one that the system takes');
  });

  it('names who sent it when the send said', async () => {
    send({ to: MEMOS, event: { type: 'NOT_DECLARED' }, by: 'memo-pack (action:Do It)' });
    await flush();

    expect(reported()[0]).toContain('by "memo-pack (action:Do It)"');
  });

  it('reports a repeat once', async () => {
    for (let i = 0; i < 3; i++) send({ to: MEMOS, event: { type: 'NOT_DECLARED' } });
    await flush();

    expect(reported()).toHaveLength(1);
  });
});

describe('what it leaves alone', () => {
  it('says nothing about an event the system takes, though not in the state it is in', async () => {
    for (const type of ['PING', 'CLOSE']) send({ to: MEMOS, event: { type } });
    await flush();

    expect(reported()).toEqual([]);
  });

  it('says nothing about an event every system receives', async () => {
    send({ to: MEMOS, event: { type: 'FEATURE_SETTINGS_UPDATED', settings: {} } });
    await flush();

    expect(reported()).toEqual([]);
  });

  it('says nothing about a system that is not running', async () => {
    send({ to: 'memo-pack/absent', event: { type: 'NOT_DECLARED' } });
    await flush();

    expect(reported()).toEqual([]);
  });
});

describe('through the untyped send', () => {
  it('reports what untypedTell could not have been typed out of', async () => {
    untypedTell(MEMOS, { type: 'BUILT_FROM_DATA' });
    await flush();

    expect(reported()[0]).toContain('Sent "BUILT_FROM_DATA"');
  });
});
