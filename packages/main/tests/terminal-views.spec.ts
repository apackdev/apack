// A window's connection to a terminal broker, as the main process joins it: a port whose other end is held here the way the
// preload holds a window's, and a case in place of the broker. Who may answer as one, and what a window may say to it, is
// the host's to decide, and is asked in its own suite.
import type { MessagePortMain } from 'electron';
import type { TerminalViewConnection, TerminalViewWindow } from '@apackdev/host/services';
import { createPortBytes, MOST_ON_THE_WAY } from '@app/preload/port-bytes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openAppWindow } from './app-window.ts';
import { resetElectronStub } from './electron-stub.ts';

type Connect = (window: TerminalViewWindow) => Promise<TerminalViewConnection>;

const services = vi.hoisted(() => ({ connect: (_target: string | undefined, _window: unknown): Promise<unknown> => Promise.reject() }));
vi.mock('@apackdev/host/services', () => ({
  connectTerminalView: (target: string | undefined, window: unknown) => services.connect(target, window),
}));

const { connectTerminalViews, joinTerminalBroker } = await import('../src/modules/terminal-views.ts');

const cleanups: (() => void)[] = [];
beforeEach(resetElectronStub);
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  vi.restoreAllMocks();
});

/** Bytes as they arrive, counted without being joined */
function arrivals() {
  const chunks: Uint8Array[] = [];
  let count = 0;
  return {
    add: (chunk: Uint8Array) => {
      chunks.push(chunk);
      count += chunk.length;
    },
    count: () => count,
    all: () => Buffer.concat(chunks),
    text: () => Buffer.concat(chunks).toString('latin1'),
  };
}

/** A thing that changes: `until` answers once what a case waits for has come about */
function changing() {
  const woken = new Set<() => void>();
  return {
    changed: () => {
      for (const wake of woken) wake();
    },
    until: (enough: () => boolean) =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (!enough()) return;
          woken.delete(check);
          resolve();
        };
        woken.add(check);
        check();
      }),
  };
}

/** How much is said at a time where a case is about a great deal */
const PIECE = 64 * 1024;

/** The broker a case is, at the end of the one connection that it is joined by */
function broker() {
  const { changed, until } = changing();
  const sent = arrivals();
  const untaken: (() => void)[] = [];
  let window: TerminalViewWindow | undefined;
  /** What it has yet to say, which it goes on with whenever it isn't held back */
  let unsaid = Buffer.alloc(0);
  let isGone = false;
  let isPaused = false;
  let isSlow = false;
  const sayOn = () => {
    while (!isPaused && unsaid.length > 0) {
      const piece = unsaid.subarray(0, PIECE);
      unsaid = unsaid.subarray(PIECE);
      window!.bytes(piece);
    }
  };
  const connection: TerminalViewConnection = {
    send(bytes, taken) {
      sent.add(bytes);
      if (isSlow) untaken.push(taken);
      else taken();
      changed();
    },
    pause: () => void (isPaused = true),
    resume() {
      isPaused = false;
      sayOn();
    },
    close() {
      isGone = true;
      changed();
    },
  };
  const connect: Connect = async (joined) => {
    window = joined;
    return connection;
  };
  return {
    connect,
    until,
    sent,
    say(bytes: string | Uint8Array) {
      unsaid = Buffer.concat([unsaid, Buffer.from(bytes)]);
      sayOn();
    },
    unsaid: () => unsaid.length,
    leave: () => window!.closed(),
    gone: () => isGone,
    /** Reads nothing more of what it is sent, until it is told to catch up */
    fallBehind: () => (isSlow = true),
    catchUp() {
      isSlow = false;
      for (const taken of untaken.splice(0)) taken();
    },
  };
}

/** A port as the main process has it, whose listeners are handed `{ data }`, over one of Node's */
function asMainPort(port: MessagePort): MessagePortMain {
  const main = {
    postMessage: (message: unknown) => port.postMessage(message),
    start: () => port.start(),
    close: () => port.close(),
    on(event: 'message' | 'close', listener: (event?: { data: unknown }) => void) {
      port.addEventListener(event, (heard) => listener(event === 'message' ? { data: (heard as MessageEvent).data } : undefined));
      return main;
    },
  };
  return main as unknown as MessagePortMain;
}

/**
 * A window's end of a connection, and the port it asked with. It takes in what arrives unless it was told to be
 * `slow`, in which case that waits for `takeIn`.
 */
function askingWindow({ slow = false } = {}) {
  const { port1, port2 } = new MessageChannel();
  const { changed, until } = changing();
  const got = arrivals();
  const untaken: (() => void)[] = [];
  let over = 0;
  const main = createPortBytes(port1, {
    bytes(bytes, taken) {
      got.add(bytes);
      if (slow) untaken.push(taken);
      else taken();
      changed();
    },
  });
  port1.addEventListener('message', ({ data }) => main.receive(data));
  port1.addEventListener('close', () => {
    over += 1;
    changed();
  });
  port1.start();
  cleanups.push(() => port1.close());
  return {
    asked: port2,
    port: asMainPort(port2),
    until,
    got,
    send: (...bytes: number[]) => main.send(Uint8Array.from(bytes)),
    sendAll: (bytes: Uint8Array) => main.send(bytes),
    takeIn: () => {
      for (const taken of untaken.splice(0)) taken();
    },
    over: () => over,
    close: () => port1.close(),
  };
}

/** `size` bytes in which each place holds its own number, so one lost, doubled or out of order shows */
const numbered = (size: number) => Buffer.from(new Uint32Array(size / 4).map((_, index) => index).buffer);

describe('a joined window', () => {
  it('is heard and answered, with what it said before the broker was found', async () => {
    const [far, near] = [broker(), askingWindow()];
    near.send(1, 2);
    const found = Promise.withResolvers<void>();
    void joinTerminalBroker(near.port, async (window) => {
      await found.promise;
      return far.connect(window);
    });
    near.send(3);
    found.resolve();
    await far.until(() => far.sent.count() >= 3);
    near.send(4);
    await far.until(() => far.sent.count() >= 4);
    expect(far.sent.text()).toBe('\x01\x02\x03\x04');

    far.say('ABC');
    far.say('DEF');
    await near.until(() => near.got.count() >= 6);
    expect(near.got.text()).toBe('ABCDEF');
  });

  it('is left with the broker, after the last bytes that sent', async () => {
    const [far, near] = [broker(), askingWindow()];
    await joinTerminalBroker(near.port, far.connect);
    far.say('last words');
    far.leave();
    await near.until(() => near.over() > 0);
    expect(near.got.text()).toBe('last words');
    expect(near.over()).toBe(1);
  });

  it('ends its connection when it goes, also before the broker was found', async () => {
    const [far, near] = [broker(), askingWindow()];
    await joinTerminalBroker(near.port, far.connect);
    near.close();
    await far.until(() => far.gone());

    const [late, early] = [broker(), askingWindow()];
    const found = Promise.withResolvers<void>();
    const joining = joinTerminalBroker(early.port, async (window) => {
      await found.promise;
      return late.connect(window);
    });
    early.close();
    await early.until(() => early.over() > 0);
    found.resolve();
    await joining;
    await late.until(() => late.gone());
  });

  it('is over at once where no broker is to be drawn from, which the log says', async () => {
    const near = askingWindow();
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await joinTerminalBroker(near.port, () => Promise.reject(new Error('No terminal broker answers')));
    await near.until(() => near.over() > 0);
    expect(String(logged.mock.calls)).toContain('No terminal broker answers');
  });
});

describe('a side that does not keep up', () => {
  const ALL = MOST_ON_THE_WAY * 6;

  /** A window reading nothing: what the broker has to say stays with the broker, and none of it is lost */
  it('holds the broker back while the window has too much to take in, and goes on as it does', async () => {
    const [far, near] = [broker(), askingWindow({ slow: true })];
    await joinTerminalBroker(near.port, far.connect);
    const all = numbered(ALL);
    far.say(all);
    await near.until(() => near.got.count() >= MOST_ON_THE_WAY);
    expect(ALL - far.unsaid(), 'the main process holds what the window has not taken in').toBeLessThan(MOST_ON_THE_WAY * 1.5);

    while (near.got.count() < ALL) {
      const had = near.got.count();
      near.takeIn();
      await near.until(() => near.got.count() > had);
    }
    expect(near.got.all().equals(all), 'every byte arrived, once and in order').toBe(true);
  });

  /** A broker reading nothing: what the window sends waits in the window, whose bytes they are */
  it('holds the window back while the broker has too much to read, and goes on as it does', async () => {
    const [far, near] = [broker(), askingWindow()];
    await joinTerminalBroker(near.port, far.connect);
    far.fallBehind();

    const all = numbered(ALL);
    let room = true;
    for (let from = 0; from < ALL; from += PIECE) room = near.sendAll(all.subarray(from, from + PIECE));
    expect(room, 'the window is not told to wait').toBe(false);
    // What the broker says still arrives, which is as many turns in which the window could have sent more
    for (let turn = 1; turn <= 20; turn++) {
      far.say('A');
      await near.until(() => near.got.count() >= turn);
    }
    expect(far.sent.count(), 'the main process was handed what the broker has not read').toBeLessThan(MOST_ON_THE_WAY * 1.5);

    far.catchUp();
    await far.until(() => far.sent.count() >= ALL);
    expect(far.sent.all().equals(all), 'every byte arrived, once and in order').toBe(true);
  });
});

/** Asks as a page's preload does: with the port the window drew from, and which broker it wants */
it('is joined to the broker that the page asks for', async () => {
  const [far, near] = [broker(), askingWindow()];
  const asked: (string | undefined)[] = [];
  services.connect = (target, window) => {
    asked.push(target);
    return far.connect(window as TerminalViewWindow);
  };
  connectTerminalViews();
  openAppWindow().sendPort('terminal:views', near.port, '0123456789ab');
  near.send(7);
  await far.until(() => far.sent.count() > 0);
  expect(asked).toEqual(['0123456789ab']);
});
