// What a send puts on the way, from the backend and from a window: where it goes, the event as it was written, and who
// sent it, which only a report of one that nothing takes ever reads.
import * as os from 'node:os';
import type { Port } from '@apackdev/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSends,
  defineEvents,
  senderSuffix,
  untypedAsk,
  untypedBroadcast,
  untypedSendToWindow,
  untypedTell,
  _sendToLocalSurface,
  type SurfaceEvents,
  type SystemEventMap,
} from '../../src/events/index.ts';
import { startFeTestRuntime, startTestRuntime, testRootEvents } from '../../src/testing/index.ts';

process.env.APACK_ENV ??= 'test';
process.env.APACK_USER_DATA_DIR ??= os.tmpdir();
startTestRuntime();

type Surfaces = SurfaceEvents & { memos: { type: 'MEMO_ADDED' } };
type Systems = SystemEventMap & { memos: { type: 'ADD_MEMO'; text: string }; 'default-setup/settings': { type: 'GET_SETTINGS' } };

/** What `send` put on the backend's bus, each message with the connection it is for */
function sent(send: () => void): unknown[] {
  const messages: unknown[] = [];
  const stops = [testRootEvents.onSystemSend, testRootEvents.onSurfaceSend].map((on) =>
    on((message, client) => messages.push(client === undefined ? message : [message, client])),
  );
  try {
    send();
  } finally {
    for (const stop of stops) stop();
  }
  return messages;
}

describe('from the backend', () => {
  it('carries an event exactly as it was written, whatever its fields are named, and no sender when nobody said one', () => {
    const event = { type: 'OPEN', to: 'kept', by: 'kept', client: 'kept' };
    expect(
      sent(() => {
        untypedTell('memo-pack/memos', event);
        untypedBroadcast('memo-pack/memos', event);
        untypedSendToWindow('window-1', 'memo-pack/memos', event);
      }),
    ).toEqual([{ to: 'memo-pack/memos', event }, { to: 'memo-pack/memos', event }, [{ to: 'memo-pack/memos', event }, 'window-1']]);
  });

  it("names a pack's own features by id and every other by ref, and says which pack sent it", () => {
    const events = defineEvents<Surfaces, Systems>('memo-pack');
    expect(
      sent(() => {
        events.tell('memos', { type: 'ADD_MEMO', text: 'x' });
        events.tell('default-setup/settings', { type: 'GET_SETTINGS' });
        events.broadcast('memos', { type: 'MEMO_ADDED' });
        events.sendToWindow('window-1', 'memos', { type: 'MEMO_ADDED' });
      }),
    ).toEqual([
      { to: 'memo-pack/memos', event: { type: 'ADD_MEMO', text: 'x' }, by: 'memo-pack' },
      { to: 'default-setup/settings', event: { type: 'GET_SETTINGS' }, by: 'memo-pack' },
      { to: 'memo-pack/memos', event: { type: 'MEMO_ADDED' }, by: 'memo-pack' },
      [{ to: 'memo-pack/memos', event: { type: 'MEMO_ADDED' }, by: 'memo-pack' }, 'window-1'],
    ]);
  });

  it('asks whatever answers for the app, with an object when it was given none', async () => {
    const asked: unknown[] = [];
    const stop = testRootEvents.onAsk((to, name, args, _progress, done) => {
      asked.push([to, name, args]);
      done({ ok: true, value: 3 });
      return () => {};
    });
    await expect(untypedAsk('memo-pack/memos', 'count')).resolves.toEqual({ ok: true, value: 3 });
    await untypedAsk('memo-pack/memos', 'rename', { id: 'Memo-1' });
    stop();
    expect(asked).toEqual([
      ['memo-pack/memos', 'count', {}],
      ['memo-pack/memos', 'rename', { id: 'Memo-1' }],
    ]);
  });

  it('refuses to send to one window without saying which', () => {
    expect(() => untypedSendToWindow('', 'memo-pack/memos', { type: 'MEMO_ADDED' })).toThrow('was given no connection to send to');
  });

  it('refuses to send to a surface in this window, having none', () => {
    expect(() => _sendToLocalSurface('memo-pack/memos', { type: 'MEMO_ADDED' })).toThrow('with broadcast from #generated/events');
  });
});

describe('from a window', () => {
  let stop = () => {};
  afterEach(() => stop());

  function openWindow(answer?: Port['ask']) {
    const told = vi.fn<Port['tell']>();
    const shell = vi.fn();
    stop = startFeTestRuntime({
      client: { tell: told, ...(answer && { ask: answer }) },
      stateSystem: { send: shell } as never,
      packs: { designation: (role: string) => (role === 'runs-things' ? 'memo-pack/runner' : undefined) } as never,
    });
    return { told, shell };
  }

  it('tells and asks over its own connection, by ref or by role, and puts nothing on the bus', async () => {
    const answer = vi.fn<Port['ask']>((_to, _name, _args, _progress, done) => {
      done({ ok: false, failure: { kind: 'taken', message: 'Taken' } });
      return () => {};
    });
    const { told } = openWindow(answer);
    const onBus = sent(() => {
      createSends({ by: 'memo-pack' }).tell('memo-pack/memos', { type: 'ADD_MEMO' });
      untypedTell({ role: 'runs-things' }, { type: 'START' });
    });
    expect(onBus).toEqual([]);
    expect(told.mock.calls).toEqual([
      ['memo-pack/memos', { type: 'ADD_MEMO' }, { cause: 'memo-pack' }],
      ['memo-pack/runner', { type: 'START' }, undefined],
    ]);
    await expect(untypedAsk({ role: 'runs-things' }, 'start')).resolves.toEqual({
      ok: false,
      failure: { kind: 'taken', message: 'Taken' },
    });
    expect(answer.mock.calls[0]!.slice(0, 3)).toEqual(['memo-pack/runner', 'start', {}]);
  });

  it('sends to a surface here through the shell, by its ref alone', () => {
    const { shell } = openWindow();
    createSends({ by: 'memo-pack' }).sendToSurface('memo-pack/memos', { type: 'MEMO_ADDED' });
    expect(shell.mock.calls).toEqual([
      [
        { ref: 'host/application' },
        { type: 'SEND_TO_SURFACE', surface: 'memo-pack/memos', events: [{ type: 'MEMO_ADDED' }], by: 'memo-pack' },
      ],
    ]);
    expect(() => _sendToLocalSurface('memos', { type: 'MEMO_ADDED' })).toThrow('"memos" doesn\'t name a surface');
  });

  it('sends to the shell itself, which looks for surfaces and is none', () => {
    const { shell } = openWindow();
    createSends({ by: 'memo-pack' }).sendToSurface('host/application', { type: 'SHOW_SIDE_PANEL' });
    expect(shell.mock.calls).toEqual([[{ ref: 'host/application' }, { type: 'SHOW_SIDE_PANEL' }]]);
  });
});

it('says who sent a message in a report of it, and nothing for one that does not say', () => {
  expect(senderSuffix({ by: 'default-setup (action:Summarise Thread)' })).toBe(' by "default-setup (action:Summarise Thread)"');
  expect(senderSuffix({})).toBe('');
});
