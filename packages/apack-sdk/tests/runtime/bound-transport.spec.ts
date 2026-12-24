// Sends, logging and error reports are SDK code over the bound app's bus: here the test host's
import * as os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTestRuntime, takeSystemErrors, testRootEvents } from '../../src/testing/index.ts';
import { testPacksView } from '../../src/testing/packs.ts';
import { resolveName } from '../../src/ids/index.ts';
import { untypedBroadcast } from '../../src/events/index.ts';
import { createLogger, onLog, type LogEvent } from '../../src/logger/index.ts';
import { createActionEmitter } from '../../src/services/index.ts';
import type { Message } from '../../src/events/index.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();
// services.emitter sends only to a registered surface
startTestRuntime({ packs: { ...testPacksView(), surfaceIds: () => [resolveName('memo-pack/memos')] } });

afterEach(() => {
  takeSystemErrors();
  vi.restoreAllMocks();
});

/** Everything `run` put on the bus */
function onBus(run: () => void) {
  const logs: LogEvent[] = [];
  const toSurfaces: Message[] = [];
  const outgoing: Message[] = [];
  const stop = [
    testRootEvents.onLog((e) => logs.push(e)),
    testRootEvents.onSurfaceSend((e) => toSurfaces.push(e)),
    testRootEvents.onOutgoing((e) => outgoing.push(e)),
  ];
  try {
    run();
  } finally {
    stop.forEach((unsubscribe) => unsubscribe());
  }
  return { logs, toSurfaces, outgoing };
}

describe('on the bound bus', () => {
  it('untypedBroadcast and services.emitter.broadcast go to the bus, which delivers them, not to the clients directly', () => {
    const sent = onBus(() => {
      // The untyped send takes the id a surface runs under; the emitter takes the name an action writes
      untypedBroadcast('memo-pack/memos', { type: 'MEMO_ADDED' });
      createActionEmitter().broadcast('memo-pack/memos', { type: 'MEMO_REMOVED' });
    });
    expect(sent.toSurfaces).toEqual([
      { to: 'memo-pack/memos', event: { type: 'MEMO_ADDED' } },
      { to: 'memo-pack/memos', event: { type: 'MEMO_REMOVED' } },
    ]);
    expect(sent.outgoing).toEqual([]);
  });

  it('onLog hears the bus until it is stopped', () => {
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    const heard: unknown[] = [];
    const stop = onLog((event) => heard.push(event));
    testRootEvents.emitLog({ level: 'debug', message: 'x' });
    stop();
    testRootEvents.emitLog({ level: 'debug', message: 'y' });
    expect(heard).toEqual([{ level: 'debug', message: 'x' }]);
  });

  it('createLogger emits one redacted log event per entry, with meta that JSON holds and an error stack, and prints only through the bus', () => {
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});
    const circular: Record<string, unknown> = { apiKey: 'plain', fn: () => {} };
    circular.self = circular;
    const failure = new Error('bad key sk-proj-abcdef1234567890');
    const { logs } = onBus(() => createLogger('memos').error('saving sk-ant-abcdef1234567890 failed', { error: failure, circular }));
    expect(logs).toEqual([
      {
        level: 'error',
        source: 'memos',
        message: 'saving [redacted] failed',
        meta: {
          error: { name: 'Error', message: 'bad key [redacted]', stack: expect.stringContaining('bad key [redacted]') },
          circular: { apiKey: '[redacted]', fn: '[Function]', self: '[Circular Reference]' },
        },
        stack: expect.stringContaining('bad key [redacted]'),
      },
    ]);
    // The test host prints each log event once, as the app's log capture does
    expect(printed).toHaveBeenCalledTimes(1);
  });

  /**
   * The case that used to throw from inside the logger.
   *
   * `JSON.stringify` refuses a BigInt and the meta pass had no branch for one, so logging a query row threw —
   * on data this app's own database returns, which is the reason the socket has an encoder for them at all.
   */
  it('logs a BigInt as its digits rather than throwing', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});

    const { logs } = onBus(() => createLogger('memos').info('a row', { id: 'Note-1', count: 9007199254740993n }));

    expect(logs[0].meta).toEqual({ id: 'Note-1', count: '9007199254740993' });
  });

  it('gives an error entry without an error the stack where it was logged', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { logs } = onBus(() => createLogger('memos').error('no error given'));
    expect(logs[0].stack).toContain('bound-transport.spec.ts');
  });
});
