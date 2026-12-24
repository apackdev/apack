// What a client tells a system reaches the bus only when a registered system accepts its type, with the connection it came
// on beside it, and is logged by type, target and sender, never by payload
import { testPack } from '@apackdev/host/testing';
import { describe, expect, it } from 'vitest';
import { state } from '@apackdev/state';
import { testRootEvents } from '@apackdev/sdk/testing';
import type { LogEvent } from '@apackdev/sdk/logger';
import '../packs/runtime/test-host.ts';
import { receiveClientEvent, UnknownClientEventError } from '../../src/bus/client-events.ts';
import { hostPack } from '../../src/features/registration.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

const registry = createPackRegistry();
const memos = state<{}, { type: 'PING' } | { type: 'TERMINAL_INPUT' }, { COUNT: { args: {}; answer: number } }>()({
  on: { PING: () => {}, TERMINAL_INPUT: () => {} },
  answers: { COUNT: () => 1 },
});
registry.registerPack(hostPack());
registry.registerPack(testPack({ id: 'memo-pack', features: { memos: { system: memos, commands: { reset: () => {} } } } }));

/** The incoming events and log events `run` produces */
function during(run: () => void): { incoming: unknown[]; logs: LogEvent[] } {
  const incoming: unknown[] = [];
  const logs: LogEvent[] = [];
  const stops = [
    testRootEvents.onSystemSend((message, client) => {
      incoming.push([message, client]);
    }),
    testRootEvents.onLog((event) => {
      logs.push(event);
    }),
  ];
  try {
    run();
  } finally {
    stops.forEach((stop) => stop());
  }
  return { incoming, logs };
}

describe('receiveClientEvent', () => {
  it('puts an accepted event on the bus as told on its connection, and logs its type and target', () => {
    const message = { to: 'memo-pack/memos', event: { type: 'PING', note: 'hi' } };
    const { incoming, logs } = during(() => receiveClientEvent(registry, message, 'window:1'));
    expect(incoming).toEqual([[message, 'window:1']]);
    expect(logs).toEqual([expect.objectContaining({ level: 'info', source: 'app-events', meta: { to: 'memo-pack/memos' } })]);
    expect(logs[0]!.message).toContain('PING');
  });

  it('logs who sent it, which is identity rather than payload', () => {
    const message = { to: 'memo-pack/memos', event: { type: 'PING' }, by: 'other-pack' };
    const { logs } = during(() => receiveClientEvent(registry, message));
    expect(logs[0]!.meta).toEqual({ to: 'memo-pack/memos', by: 'other-pack' });
  });

  /**
   * The guard for the finding: `terminal.TERMINAL_INPUT` carries a keystroke, and this seam logged whole event
   * payloads into `main.log` and `main.jsonl` — so a password typed at a `sudo` prompt was written to disk.
   *
   * It searches the serialized record rather than one field, because the defect is "a payload reached a log",
   * not "that expression reached a log": re-adding it anywhere, under any key or through a future summarizer,
   * puts the sentinel back and fails this.
   */
  it('lets no part of a payload reach a log, by any field', () => {
    const sentinel = 'pa55word-sentinel';
    const message = {
      to: 'memo-pack/memos',
      event: { type: 'TERMINAL_INPUT', data: sentinel, nested: { also: sentinel }, many: [sentinel, sentinel] },
    };
    const { logs } = during(() => receiveClientEvent(registry, message));
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs[0])).not.toContain(sentinel);
  });

  // Pack code may send the bus what HostSystemEvents declares, from a frontend as from a backend: typed for both, so
  // refused here, a send that compiled failed only on the client path
  it("accepts what the host's bus takes, and only that", () => {
    const message = { to: 'host/bus', event: { type: 'PACK_CHANGED', packId: 'memo-pack' } };
    expect(during(() => receiveClientEvent(registry, message)).incoming).toEqual([[message, undefined]]);
    expect(() => receiveClientEvent(registry, { to: 'host/bus', event: { type: 'RELOAD_PACK' } })).toThrow(
      'Unknown event "RELOAD_PACK" for system "host/bus"',
    );
  });

  it.each([
    [{ to: 'memo-pack/missing', event: { type: 'PING' } }, 'Unknown system: "memo-pack/missing"'],
    [{ to: 'memo-pack/missing', event: { type: 'PING' }, by: 'other-pack' }, 'Unknown system: "memo-pack/missing" sent by "other-pack"'],
    [{ to: 'memo-pack/memos', event: { type: 'PONG' } }, 'Unknown event "PONG" for system "memo-pack/memos"'],
    [
      { to: 'memo-pack/memos', event: { type: 'COUNT' } },
      'Told "COUNT" to "memo-pack/memos", which does that when it is asked: nothing ran. Ask it (`ask`).',
    ],
    [
      { to: 'memo-pack/memos', event: { type: 'reset' }, by: 'other-pack' },
      'Told "reset" by "other-pack" to "memo-pack/memos", which does that when it is asked: nothing ran. Ask it (`ask`).',
    ],
  ])('rejects %o, sending and logging nothing', (event, message) => {
    const { incoming, logs } = during(() => {
      expect(() => receiveClientEvent(registry, event)).toThrow(new UnknownClientEventError(message));
    });
    expect(incoming).toEqual([]);
    expect(logs).toEqual([]);
  });
});
