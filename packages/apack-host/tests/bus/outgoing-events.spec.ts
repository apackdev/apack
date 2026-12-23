import { createNativePackTestRegistry } from '@apackdev/host/testing';
// The counterpart of client-events.spec.ts: a client's event is checked against what a system accepts,
// and a system's event against what the surface declares it receives. A send nobody declared is reported
// as a system error and dropped, rather than thrown — the caller is a running system.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '@apackdev/sdk/testing';
import { onLog } from '@apackdev/sdk/logger';
import type { Message } from '@apackdev/sdk/events';
import { createAppBus, type BackendBus } from '../../src/bus/index.ts';
import { HOST_ENTITY_TYPES } from '../../src/app-state/index.ts';
import { hostRegistration } from '../../src/features/registration.ts';

const registry = createNativePackTestRegistry();
startTestRuntime({ entityTypes: HOST_ENTITY_TYPES, packs: registry });

const machine = state()({});
/** The memos feature: a system that takes PING, and a surface receiving what the system sends it */
const memoFeatures = {
  memos: { system: { machine, receives: ['PING'] }, surface: { receives: ['MEMOS_CONNECTED', 'MEMO_ADDED'] } },
};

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
  registry.registerPack({ id: 'memo-pack', features: memoFeatures });
  registry.registerPack(hostRegistration());
  bus = createAppBus(registry).start();
  await connect();
  // Each case measures its own sends, after host systems publish their initial state.
  outgoing.length = 0;
});

afterEach(() => {
  bus.stop();
  stopOutgoing();
  registry.unregisterPack('memo-pack');
  registry.unregisterPack('host');
  takeSystemErrors();
});

describe('an event a system sends to a surface', () => {
  // Where it goes travels beside the event, so a field of the event's own is never taken for it
  it('reaches the client exactly as sent, a surfaceId field of its own included', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1', surfaceId: 'default-setup/notes' } });
    expect(delivered()).toEqual([{ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1', surfaceId: 'default-setup/notes' } }]);
  });

  it('is delivered when the surface declares it', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered().map(({ event }) => event.type)).toEqual(['MEMO_ADDED']);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('is dropped and reported when the surface declares no such type', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    expect(delivered()).toEqual([]);
    const [error] = takeSystemErrors();
    expect(error?.message).toContain('MEMO_SHREDDED');
    expect(error?.message).toContain('memo-pack/memos');
    expect(error?.message).toContain('declares no such event');
  });

  // The sender is in the message for this report alone: nothing routes on it or refuses for it
  it('names who sent it in the report', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' }, by: 'other-pack (action:Shred Memo)' });
    expect(takeSystemErrors()[0]?.message).toContain('sent by "other-pack (action:Shred Memo)"');
  });

  it('reads the same without a sender, rather than saying one is missing', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    const [error] = takeSystemErrors();
    expect(error?.message).toContain('Dropped "MEMO_SHREDDED" sent to');
    expect(error?.message).not.toMatch(/sent by|undefined/);
  });

  // A repeat is reported once, and the same wrong event from another sender is another mistake to find
  it('is reported for each who sends it, not just the first', async () => {
    for (const by of ['one-pack (action:A)', 'one-pack (action:B)', 'one-pack (action:A)'])
      await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' }, by });
    expect(takeSystemErrors().map((e) => e.message.match(/\(action:\w\)/)?.[0])).toEqual(['(action:A)', '(action:B)']);
  });

  /**
   * Still a SYSTEM_ERROR, so takeSystemErrors fails the pack test that left it — and `diagnostic`, so
   * the app doesn't raise a toast over it. The reader is whoever wrote the send, the message is already
   * in the app's log where they are looking, and the person using the app can do nothing about it.
   */
  it('is reported as a diagnostic, which is recorded and logged but not shown to the user', async () => {
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors().map((e) => e.severity)).toEqual(['diagnostic']);
  });

  // The case the notes bug's neighbours live in: a surface id nothing registered declares
  it('is dropped and reported when no pack declares that surface at all', async () => {
    await send({ to: 'ghost', event: { type: 'MEMO_ADDED' } });
    expect(delivered()).toEqual([]);
    const [error] = takeSystemErrors();
    expect(error?.message).toContain('ghost');
    expect(error?.message).toContain('no registered pack declares');
  });

  it('delivers to a host surface, whose types the host declares and no pack widens', async () => {
    await send({ to: 'host/application', event: { type: 'SURFACE_VISIBILITY_UPDATED', surfaceVisibility: {} } });
    expect(delivered().map(({ event }) => event.type)).toContain('SURFACE_VISIBILITY_UPDATED');
    expect(takeSystemErrors()).toEqual([]);
  });

  // Onboarding's last action tells the shell to leave its onboarding layout; dropped, the shell waited for a reconnect
  it('delivers ONBOARDING_COMPLETE to the application surface', async () => {
    await send({ to: 'host/application', event: { type: 'ONBOARDING_COMPLETE' } });
    expect(delivered().map(({ event }) => event.type)).toContain('ONBOARDING_COMPLETE');
    expect(takeSystemErrors()).toEqual([]);
  });

  it('drops an event a host surface does not declare, so the host is checked like a pack', async () => {
    await send({ to: 'host/application', event: { type: 'APPLICATION_EXPLODE' } });
    expect(delivered().map(({ event }) => event.type)).not.toContain('APPLICATION_EXPLODE');
    expect(takeSystemErrors()[0]?.message).toContain('APPLICATION_EXPLODE');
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
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors().map((e) => e.message)).toHaveLength(1);
    // The same pair again is silent; a different type on the same surface is not
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors()).toEqual([]);
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_BURNED' } });
    expect(takeSystemErrors()).toHaveLength(1);
  });
});

describe('surface delivery during transactional replacement', () => {
  it('keeps delivering through the incumbent after candidate refusal', async () => {
    const previous = registry.getPackRegistration('memo-pack');
    expect(() => registry.replacePack({ id: 'memo-pack', features: {} })).toThrow();
    expect(registry.getPackRegistration('memo-pack')).toBe(previous);
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered()).toHaveLength(1);
    expect(takeSystemErrors()).toEqual([]);
  });

  it('delivers through an accepted replacement without suppressing invalid events', async () => {
    registry.replacePack({ id: 'memo-pack', features: memoFeatures });
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
    expect(delivered()).toHaveLength(1);
    await send({ to: 'memo-pack/memos', event: { type: 'MEMO_SHREDDED' } });
    expect(takeSystemErrors()).toHaveLength(1);
  });

  it('reports sends to a genuinely removed pack', async () => {
    registry.unregisterPack('memo-pack');
    outgoing.length = 0;
    try {
      await send({ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED', id: 'memo-1' } });
      expect(delivered()).toEqual([]);
      expect(takeSystemErrors()[0]?.message).toContain('no registered pack declares');
    } finally {
      registry.registerPack({ id: 'memo-pack', features: memoFeatures });
    }
  });
});

describe('a surface no pack declares', () => {
  it('has its sends dropped and reported', async () => {
    await send({ to: 'not-a-surface', event: { type: 'ANYTHING_AT_ALL' } });
    expect(delivered()).toEqual([]);
    expect(takeSystemErrors()[0]?.message).toContain('no registered pack declares');
  });
});
