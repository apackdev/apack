// This window's connection to the backend: what waits for one, what ends with one, and what the window hears when there
// will be none. The backend is the other end of a link in memory, which records what reaches it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { join, listen, memoryPair, type Outcome, type Port } from '@apackdev/link';
import type { _ApiStatusEvent, _BackendPortTransport } from '@apackdev/sdk/fe';
import { createWindowTransport, type TransportSubscriber } from '../../src/transport/index.ts';

type Asked = { name: string; args: unknown; answer(outcome: Outcome): void; left: boolean };
type Followed = { view: string; show(value: unknown): void; stopped: boolean };

/** Lets everything sent over the link in memory arrive */
const arrived = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The main process, which gives the window its ports and says how the backend is */
function mainProcess(
  status: { running: boolean; error?: { message: string }; restartAttempts: number } = { running: false, restartAttempts: 0 },
) {
  let give!: (over: _BackendPortTransport, info: { generation: number }) => void;
  let tell!: (event: _ApiStatusEvent) => void;
  let generation = 0;
  const bridge = {
    backendPort: {
      connect(taken: typeof give) {
        give = taken;
        return () => {};
      },
    },
    apiStatus: {
      getStatus: async () => ({ startupId: '', logPath: '', rendererLogPath: '', appEventsLogPath: '', ...status }),
      onEvent(heard: typeof tell) {
        tell = heard;
        return () => {};
      },
    },
  };
  return {
    transport: createWindowTransport(() => bridge),
    status: (event: _ApiStatusEvent) => tell(event),
    /** Gives the window a port, with a backend at its other end */
    connect() {
      const [window, over] = memoryPair();
      const heard: string[] = [];
      const asked: Asked[] = [];
      const followed: Followed[] = [];
      const system: Port = {
        tell: (to, event) => void heard.push(`tell ${to} ${(event as { type: string }).type}`),
        ask(to, name, args, _heard, answer) {
          const ask: Asked = { name, args, answer, left: false };
          heard.push(`ask ${to} ${name}`);
          asked.push(ask);
          return () => {
            ask.left = true;
          };
        },
        follow(feature, view, _args, show) {
          const following: Followed = { view, show, stopped: false };
          heard.push(`follow ${feature} ${view}`);
          followed.push(following);
          return {
            stop: () => {
              following.stopped = true;
            },
            caughtUp: (then) => then(),
          };
        },
      };
      const window2 = join(listen(over), system);
      give(window as _BackendPortTransport, { generation: ++generation });
      return { heard, asked, followed, tell: (to: string, event: unknown) => window2.tell(to, event), end: () => over.close() };
    },
  };
}

const FATAL: _ApiStatusEvent = { type: 'api:fatal', source: 'backend', message: 'db corrupt', stack: 'at open' };
const DONE = { ok: true, value: 'done' } as const;

let reported: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  reported = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

/** What a subscriber heard, in order */
function subscriber() {
  const heard: unknown[] = [];
  const on: TransportSubscriber = {
    onConnected: () => heard.push('connected'),
    onDisconnected: () => heard.push('disconnected'),
    onFailed: (why) => heard.push(['failed', why]),
    onMessage: (message) => heard.push(message),
  };
  return { on, heard };
}

/** Asks, and keeps how it ended */
function asking(transport: Port, name: string, args: unknown = {}) {
  const ended = vi.fn<(outcome: Outcome) => void>();
  const leave = transport.ask('ext/notes', name, args, () => {}, ended);
  return { ended, leave };
}

/** Follows, and keeps what it was shown and how it ended */
function following(transport: Port, view: string) {
  const shown = vi.fn<(update: unknown) => void>();
  const over = vi.fn();
  const { stop } = transport.follow('ext/notes', view, {}, shown, over);
  return { shown, over, stop };
}

describe('what is made before there is a connection', () => {
  it('goes over the first, in the order it was made', async () => {
    const main = mainProcess();
    main.transport.tell('ext/notes', { type: 'FIRST' });
    const ask = asking(main.transport, 'second', { of: 4 });
    const view = following(main.transport, 'third');
    main.transport.tell('ext/notes', { type: 'FOURTH' });
    const backend = main.connect();
    await arrived();
    expect(backend.heard).toEqual(['tell ext/notes FIRST', 'ask ext/notes second', 'follow ext/notes third', 'tell ext/notes FOURTH']);
    expect(backend.asked[0]!.args).toEqual({ of: 4 });
    backend.asked[0]!.answer(DONE);
    backend.followed[0]!.show('a value');
    await arrived();
    expect(ask.ended.mock.calls.map(([outcome]) => outcome)).toEqual([DONE]);
    expect(view.shown.mock.calls.map(([update]) => update)).toEqual(['a value']);
  });

  it('never goes when it was taken back first', async () => {
    const main = mainProcess();
    const ask = asking(main.transport, 'left');
    const view = following(main.transport, 'stopped');
    asking(main.transport, 'kept');
    ask.leave();
    view.stop();
    const backend = main.connect();
    await arrived();
    expect(backend.heard).toEqual(['ask ext/notes kept']);
    expect(ask.ended).not.toHaveBeenCalled();
  });

  it('is told why when the link cannot carry it, and what was made after it still goes', async () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    const first = asking(main.transport, 'first');
    const refused = asking(main.transport, 'second', { size: 1n });
    main.transport.tell('ext/notes', { type: 'BIG', size: 1n });
    const third = asking(main.transport, 'third');
    const backend = main.connect();
    await arrived();
    for (const { answer } of backend.asked) answer(DONE);
    await arrived();
    expect(backend.heard).toEqual(['ask ext/notes first', 'ask ext/notes third']);
    expect([first.ended.mock.calls[0]![0], third.ended.mock.calls[0]![0]]).toEqual([DONE, DONE]);
    expect(refused.ended.mock.calls.map(([outcome]) => outcome)).toEqual([
      { ok: false, failure: { kind: 'failed', message: expect.any(String) } },
    ]);
    // An event has nobody to answer, so it is reported
    expect(reported).toHaveBeenCalledOnce();
    expect(heard).toEqual(['connected']);
  });

  it('may be too much for the connection, which is then not said to be there', () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    for (let i = 0; i < 20_000; i++) main.transport.tell('ext/notes', { type: 'MORE' });
    main.connect();
    expect(heard).toEqual(['disconnected']);
  });
});

describe('a connection that ends', () => {
  it('ends what was asked over it, and its views are followed again over the next', async () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    const first = main.connect();
    const ask = asking(main.transport, 'interrupted');
    const view = following(main.transport, 'list');
    await arrived();
    first.followed[0]!.show('before');
    await arrived();
    first.end();
    await arrived();
    expect(ask.ended.mock.calls.map(([outcome]) => outcome)).toEqual([
      { ok: false, failure: expect.objectContaining({ kind: 'disconnected' }) },
    ]);
    expect(view.over).not.toHaveBeenCalled();

    const second = main.connect();
    await arrived();
    expect(second.heard).toEqual(['follow ext/notes list']);
    second.followed[0]!.show('after');
    await arrived();
    expect(view.shown.mock.calls.map(([update]) => update)).toEqual(['before', 'after']);
    expect(heard).toEqual(['connected', 'disconnected', 'connected']);
  });

  it('is followed by the next without a view stopped while it lasted or since', async () => {
    const main = mainProcess();
    const first = main.connect();
    const during = following(main.transport, 'during');
    const since = following(main.transport, 'since');
    await arrived();
    during.stop();
    await arrived();
    expect(first.followed.map(({ view, stopped }) => [view, stopped])).toEqual([
      ['during', true],
      ['since', false],
    ]);
    first.end();
    await arrived();
    since.stop();
    const second = main.connect();
    await arrived();
    expect(second.heard).toEqual([]);
  });

  it('may be the one a new port takes the place of', async () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    const first = main.connect();
    const ask = asking(main.transport, 'interrupted');
    await arrived();
    const second = main.connect();
    expect(heard).toEqual(['connected', 'disconnected', 'connected']);
    expect(ask.ended).toHaveBeenCalledOnce();
    asking(main.transport, 'after');
    await arrived();
    expect([first.heard, second.heard]).toEqual([['ask ext/notes interrupted'], ['ask ext/notes after']]);
    expect(first.asked[0]!.left).toBe(true);
  });
});

describe('a backend that failed for good', () => {
  it.each<[_ApiStatusEvent, string, string | undefined]>([
    [FATAL, '[backend] db corrupt', 'at open'],
    [{ type: 'api:stopped', error: { message: 'exited with 1', stack: 'at boot' }, restarting: false }, 'exited with 1', 'at boot'],
    [{ type: 'api:error', error: 'Max restart attempts reached' }, 'Max restart attempts reached', undefined],
  ])('ends what waits, and says why: %j', (event, message, stack) => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    const ask = asking(main.transport, 'waiting');
    const view = following(main.transport, 'list');
    main.status(event);
    expect(ask.ended.mock.calls.map(([outcome]) => outcome)).toEqual([{ ok: false, failure: { kind: 'unavailable', message } }]);
    expect(view.over.mock.calls.map(([why]) => why)).toEqual([{ kind: 'unavailable', message }]);
    expect(heard).toEqual([['failed', { message, stack }]]);
    // There is nothing to wait for
    expect(asking(main.transport, 'later').ended).toHaveBeenCalledExactlyOnceWith({ ok: false, failure: { kind: 'unavailable', message } });
  });

  it('may have done so before the window began to listen', async () => {
    const main = mainProcess({ running: false, error: { message: 'Max restart attempts reached' }, restartAttempts: 3 });
    const ask = asking(main.transport, 'waiting');
    await arrived();
    expect(ask.ended).toHaveBeenCalledExactlyOnceWith({
      ok: false,
      failure: { kind: 'unavailable', message: 'Max restart attempts reached' },
    });
  });

  it('is waited for again once it is being started, and not given up on while it is', async () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    main.status({ type: 'api:stopped', error: { message: 'exited with 1' }, restarting: true });
    expect(heard).toEqual([]);
    main.status(FATAL);
    main.status({ type: 'api:restarting', attempt: 1, maxAttempts: 3, startupId: 'second' });
    const ask = asking(main.transport, 'waiting');
    expect(ask.ended).not.toHaveBeenCalled();
    const backend = main.connect();
    await arrived();
    expect(backend.heard).toEqual(['ask ext/notes waiting']);
  });
});

describe('a subscriber', () => {
  it('that comes late is told how the connection stands, once', async () => {
    const main = mainProcess();
    main.connect();
    const late = subscriber();
    main.transport.subscribe(late.on);
    const gone = subscriber();
    main.transport.subscribe(gone.on)();
    await arrived();
    expect([late.heard, gone.heard]).toEqual([['connected'], []]);

    const failed = mainProcess();
    failed.status(FATAL);
    const after = subscriber();
    failed.transport.subscribe(after.on);
    await arrived();
    expect(after.heard).toEqual([['failed', { message: '[backend] db corrupt', stack: 'at open' }]]);
  });

  it('hears what a system tells a surface', async () => {
    const main = mainProcess();
    const { on, heard } = subscriber();
    main.transport.subscribe(on);
    const backend = main.connect();
    backend.tell('ext/notes', { event: { type: 'NOTE_ADDED', id: 'n1' }, from: 'ext' });
    await arrived();
    expect(heard).toEqual(['connected', { to: 'ext/notes', event: { type: 'NOTE_ADDED', id: 'n1' }, from: 'ext' }]);
  });
});
