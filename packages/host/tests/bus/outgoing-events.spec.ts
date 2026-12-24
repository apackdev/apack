// The counterpart of client-events.spec.ts: a send to a surface goes out to the windows when a registered pack has that
// surface. One to any other is reported as a system error and dropped, rather than thrown, since a running system made it.
// What events a surface takes is the compiler's to check, where the sender names it.
import { testPack } from '@apackdev/host/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { onLog } from '@apackdev/sdk/events';
import type { Message } from '@apackdev/sdk/events';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { hostPack } from '../../src/features/registration.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

/** A feature with a surface, and one without */
const memoPack = testPack({
  id: 'memo-pack',
  features: {
    memos: { system: state()({}), surface: { label: 'Memos', icon: 'File', page: './page.vue' } },
    trash: { system: state()({}) },
  },
});

let bus: BackendBus;
const outgoing: Message[] = [];
/** What reached a surface, less the SYSTEM_ERROR events reportError sends there itself */
const delivered = () => outgoing.filter(({ event }) => event.type !== 'SYSTEM_ERROR' && event.type !== 'CLIENT_CONNECTED');
let stopOutgoing: () => void;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Sends to a surface are dropped until a client connects, so every case connects first */
async function connect(): Promise<void> {
  testRootEvents.emitConnected();
  await flush();
}

async function send(message: Message): Promise<void> {
  bus.send({ type: 'OUTGOING', message });
  await flush();
}

beforeEach(async () => {
  outgoing.length = 0;
  stopOutgoing = testRootEvents.onOutgoing((event) => {
    outgoing.push(event);
  });
  registry.registerPack(memoPack);
  registry.registerPack(hostPack());
  bus = createAppBus(registry).start();
  await connect();
  // Each case measures its own sends, after host systems publish their initial state.
  outgoing.length = 0;
});

afterEach(() => {
  bus.stop();
  stopOutgoing();
  if (registry.getPackRegistration('memo-pack')) registry.unregisterPack('memo-pack');
  registry.unregisterPack('host');
  takeSystemErrors();
});

describe('an event a system sends to a surface', () => {
  // Where it goes travels beside the event, so a field of the event's own is never taken for it
  it('reaches the client exactly as sent, a surfaceId field of its own included', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1', surfaceId: 'default-setup/pages' } });
    expect(delivered()).toEqual([{ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1', surfaceId: 'default-setup/pages' } }]);
  });

  it('is delivered with nothing reported', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered().map(({ event }) => event.type)).toEqual(['MEMO_ADDED']);
    expect(takeSystemErrors()).toEqual([]);
  });

  it.each(['memo-pack/trash', 'memo-pack/ghost', 'ghost'])('is dropped and reported when it goes to %s, which is none', async (to) => {
    await send({ to, event: { type: 'MEMO_ADDED' } });
    expect(delivered()).toEqual([]);
    const [error] = takeSystemErrors();
    expect(error?.message).toContain(`Dropped "MEMO_ADDED" sent to "${to}"`);
    expect(error?.message).toContain('no surface of a registered pack');
  });

  it('is dropped without a word when it is what the app tells every feature, with a surface or not', async () => {
    await send({ to: 'memo-pack/trash', event: { type: 'FEATURE_SETTINGS_UPDATED', settings: {} } });
    expect(delivered()).toEqual([]);
    expect(takeSystemErrors()).toEqual([]);
  });

  // The sender is in the message for this report alone: nothing routes on it or refuses for it
  it('names who sent it in the report', async () => {
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' }, by: 'other-pack (action:Shred Memo)' });
    expect(takeSystemErrors()[0]?.message).toContain('sent by "other-pack (action:Shred Memo)"');
  });

  it('reads the same without a sender, rather than saying one is missing', async () => {
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' } });
    const [error] = takeSystemErrors();
    expect(error?.message).toContain('Dropped "MEMO_SHREDDED" sent to');
    expect(error?.message).not.toMatch(/sent by|undefined/);
  });

  // A repeat is reported once, and the same wrong event from another sender is another mistake to find
  it('is reported for each who sends it, not just the first', async () => {
    for (const by of ['one-pack (action:A)', 'one-pack (action:B)', 'one-pack (action:A)'])
      await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' }, by });
    expect(takeSystemErrors().map((e) => e.message.match(/\(action:\w\)/)?.[0])).toEqual(['(action:A)', '(action:B)']);
  });

  /**
   * Still a SYSTEM_ERROR, so takeSystemErrors fails the pack test that left it — and `diagnostic`, so
   * the app doesn't raise a toast over it. The reader is whoever wrote the send, the message is already
   * in the app's log where they are looking, and the person using the app can do nothing about it.
   */
  it('is reported as a diagnostic, which is recorded and logged but not shown to the user', async () => {
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors().map((e) => e.severity)).toEqual(['diagnostic']);
  });

  it('delivers to a surface of the app itself', async () => {
    await send({ to: 'host/application', event: { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: {} } });
    expect(delivered().map(({ event }) => event.type)).toContain('SURFACE_VISIBILITY_UPDATED');
    expect(takeSystemErrors()).toEqual([]);
  });
});

/**
 * Reporting a drop logs it, and a pack may send each log event to a surface of its own. When that surface is the
 * one being dropped, reporting a drop makes another send to drop, which waits its turn in the bus's line like any
 * other: the line never empties, and the app stops responding rather than overflowing its stack. So the test drives
 * a running bus.
 */
describe('a drop whose report produces another droppable send', () => {
  it('reports the pair once and settles, rather than feeding itself', async () => {
    // Stands in for a system that shows the app's log: every log event becomes a send to its surface, which no pack
    // here declares, so each send is dropped and reporting it logs again.
    const stopRelay = onLog(() => {
      bus.send({ type: 'OUTGOING', message: { to: 'log-pack/log', event: { type: 'LINE_LOGGED' } } });
    });
    try {
      await send({ to: 'log-pack/log', event: { type: 'LINE_LOGGED' } });
      for (let i = 0; i < 5; i++) await flush();
      const errors = takeSystemErrors().filter((e) => e.message?.includes('log-pack/log'));
      expect(errors).toHaveLength(1);
    } finally {
      stopRelay();
    }
  });

  it('still reports a different surface, so deduplication is per pair and not a global mute', async () => {
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors().map((e) => e.message)).toHaveLength(1);
    // The same pair again is silent; a different type on the same surface is not
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors()).toEqual([]);
    await send({ to: 'memo-pack/trash', event: { type: 'MEMO_BURNED' } });
    expect(takeSystemErrors()).toHaveLength(1);
  });
});

describe('a surface of a pack that is replaced', () => {
  it('is there throughout when the pack that would take its place is refused', async () => {
    expect(() => registry.replacePack({ ...memoPack, registration: { ...memoPack.registration, id: 'other-pack' } })).toThrow();
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered()).toHaveLength(1);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is gone with the pack that had it', async () => {
    registry.unregisterPack('memo-pack');
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered()).toEqual([]);
    expect(takeSystemErrors()[0]?.message).toContain('no surface of a registered pack');
  });
});
