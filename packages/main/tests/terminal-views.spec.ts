// A window's connection to the terminal broker, as the main process joins it: a port whose other end is held here the
// way the preload holds a window's, and a real socket that a case answers on as the broker.
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { MessagePortMain } from 'electron';
import { createPortBytes, MOST_ON_THE_WAY } from '@app/preload/port-bytes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserWindow, ipcMain, resetElectronStub } from './electron-stub.ts';

const services = vi.hoisted(() => ({ endpoint: (_target?: string): unknown => undefined }));
vi.mock('@apackdev/host/services', () => ({ terminalViewEndpoint: (target?: string) => services.endpoint(target) }));

const { connectTerminalViews, joinTerminalBroker } = await import('../src/modules/terminal-views.ts');

const GREETING = '{"kind":"hello","protocol":1,"role":"view"}\n';
const HELLO = '{"kind":"hello","protocol":1,"history":1000}\n';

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

/** The broker a case is: where it listens, what it was sent, and its end of the one connection it takes */
async function broker() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'main-term-'));
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\${path.basename(directory)}-${process.pid}` : path.join(directory, 't.sock');
  const { changed, until } = changing();
  const sent = arrivals();
  let peer: net.Socket | undefined;
  let gone = false;
  const server = net.createServer((connection) => {
    peer = connection;
    connection.on('error', () => {});
    connection.on('close', () => {
      gone = true;
      changed();
    });
    connection.on('data', (chunk) => {
      sent.add(chunk);
      changed();
    });
    changed();
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  const close = () => {
    peer?.destroy();
    server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  };
  cleanups.push(close);
  return {
    socket,
    until,
    sent,
    greeted: () => until(() => sent.count() >= GREETING.length),
    say: (bytes: string | Uint8Array) => peer!.write(bytes),
    peer: () => peer!,
    gone: () => gone,
    close,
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

describe('greeting the broker', () => {
  /** The greeting is all that is read here: what came in the same read as the answer is the window's already */
  it('sends the line it was given, and hands the window what follows the answer', async () => {
    const [far, near] = [await broker(), askingWindow()];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await far.greeted();
    expect(far.sent.text()).toBe(GREETING);

    far.say(`${HELLO}ABC`);
    await near.until(() => near.got.count() >= 3);
    far.say('DEF');
    await near.until(() => near.got.count() >= 6);
    expect(near.got.text()).toBe('ABCDEF');
  });

  it('reads an answer that arrives in pieces', async () => {
    const [far, near] = [await broker(), askingWindow()];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await far.greeted();
    for (const byte of HELLO) await new Promise((resolve) => far.peer().write(byte, resolve));
    far.say('ABC');
    await near.until(() => near.got.count() >= 3);
    expect(near.got.text()).toBe('ABC');
  });

  it('holds what the window sends until the broker has answered', async () => {
    const [far, near] = [await broker(), askingWindow()];
    near.send(1, 2);
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    near.send(3);
    await far.greeted();
    expect(far.sent.text(), 'bytes reached the broker ahead of its answer').toBe(GREETING);

    far.say(HELLO);
    near.send(4);
    await far.until(() => far.sent.count() >= GREETING.length + 4);
    expect(far.sent.text()).toBe(`${GREETING}\x01\x02\x03\x04`);
  });

  it('goes on with a broker whose answer carries the proof that was asked for', async () => {
    const [far, near] = [await broker(), askingWindow()];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: 'expected' });
    await far.greeted();
    far.say('{"kind":"hello","protocol":1,"history":1000,"proof":"expected"}\nABC');
    await near.until(() => near.got.count() >= 3);
    expect(near.got.text()).toBe('ABC');
  });

  /**
   * A broker that cannot answer the question is not the app's, whatever else it says: another account can hold the
   * address on Windows.
   */
  it.each([
    ['proves nothing', '{"kind":"hello","protocol":1,"history":1000}\n'],
    ['proves something else', '{"kind":"hello","protocol":1,"history":1000,"proof":"something-else"}\n'],
    ['refuses', '{"kind":"failed","session":null,"code":"HANDSHAKE","message":"no","proof":"expected"}\n'],
    ['answers something that is not a greeting', 'HTTP/1.1 400 Bad Request\n'],
    ['answers a line with nothing in it', 'null\n'],
    ['answers without end', 'x'.repeat(5000)],
  ])('is over when the broker %s: neither side hears a byte of the other', async (_what, answer) => {
    const [far, near] = [await broker(), askingWindow()];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: 'expected' });
    near.send(1, 2, 3);
    await far.greeted();
    far.say(`${answer}XYZ`);
    await near.until(() => near.over() > 0);
    await far.until(() => far.gone());
    expect(near.got.text()).toBe('');
    expect(far.sent.text(), 'what the window sent reached a broker that was not taken for ours').toBe(GREETING);
  });
});

describe('the end of a connection', () => {
  it('comes with the broker, after the last bytes it sent', async () => {
    const [far, near] = [await broker(), askingWindow()];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await far.greeted();
    far.peer().end(`${HELLO}last words`);
    await near.until(() => near.over() > 0);
    expect(near.got.text()).toBe('last words');
    expect(near.over()).toBe(1);
  });

  it('comes with the window, before the broker has answered as after', async () => {
    for (const answered of [false, true]) {
      const [far, near] = [await broker(), askingWindow()];
      joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
      await far.greeted();
      if (answered) {
        far.say(`${HELLO}A`);
        await near.until(() => near.got.count() > 0);
      }
      near.close();
      await far.until(() => far.gone());
    }
  });

  it('comes at once where nothing is listening', async () => {
    const [far, near] = [await broker(), askingWindow()];
    far.close();
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await near.until(() => near.over() > 0);
  });
});

describe('a side that does not keep up', () => {
  const ALL = MOST_ON_THE_WAY * 6;
  const PIECE = 64 * 1024;

  /** A window reading nothing: what the broker has to say stays with the broker, and none of it is lost */
  it('holds the broker back while the window has too much to take in, and goes on as it does', async () => {
    const [far, near] = [await broker(), askingWindow({ slow: true })];
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await far.greeted();
    const all = numbered(ALL);
    far.say(HELLO);
    // One piece after another, each once the one before it has been read, which is what tells how much has been
    let read = 0;
    const say = (): void => {
      if (read < ALL) far.peer().write(all.subarray(read, read + PIECE), () => ((read += PIECE), say()));
    };
    say();
    await near.until(() => near.got.count() >= MOST_ON_THE_WAY);

    // A round trip through the same socket and port is a turn in which more could have been read. Once several in a row
    // have read nothing, nothing is being read
    for (let turn = 1, still = 0, before = -1; still < 20; turn++) {
      near.send(turn % 256);
      await far.until(() => far.sent.count() >= GREETING.length + turn);
      still = read === before ? still + 1 : 0;
      before = read;
    }
    expect(read, 'the main process read on, and holds what the window has not taken in').toBeLessThan(MOST_ON_THE_WAY * 1.5);
    expect(near.got.count()).toBeLessThan(MOST_ON_THE_WAY * 1.5);

    while (near.got.count() < ALL) {
      const had = near.got.count();
      near.takeIn();
      await near.until(() => near.got.count() > had);
    }
    expect(near.got.all().equals(all), 'every byte arrived, once and in order').toBe(true);
  });

  /** A broker reading nothing: what the window sends waits in the window, whose bytes they are */
  it('holds the window back while the broker has too much to read, and goes on as it does', async () => {
    const [far, near] = [await broker(), askingWindow()];
    let posted = 0;
    joinTerminalBroker(near.port, { socket: far.socket, greeting: GREETING, proof: null });
    await far.greeted();
    far.say(`${HELLO}A`);
    await near.until(() => near.got.count() > 0);
    far.peer().pause();
    near.asked.addEventListener('message', ({ data }) => {
      if (data instanceof Uint8Array) posted += data.length;
    });

    const all = numbered(ALL);
    let room = true;
    for (let from = 0; from < ALL; from += PIECE) room = near.sendAll(all.subarray(from, from + PIECE));
    expect(room, 'the window is not told to wait').toBe(false);
    // What the broker says still arrives, which is as many turns in which the window could have sent more
    for (let turn = 2; turn <= 20; turn++) {
      far.say('A');
      await near.until(() => near.got.count() >= turn);
    }
    expect(posted, 'the main process was handed what the broker has not read').toBeLessThan(MOST_ON_THE_WAY * 1.5);

    far.peer().resume();
    await far.until(() => far.sent.count() >= GREETING.length + ALL);
    expect(far.sent.all().subarray(GREETING.length).equals(all), 'every byte arrived, once and in order').toBe(true);
  });
});

describe('asking for a connection', () => {
  /** The message a page's preload asks with, from `frame` of a page that is `window`'s own unless a case says otherwise */
  function ask(near: ReturnType<typeof askingWindow>, target?: unknown, from: { frame?: object; owner?: object } = {}) {
    const sender = { mainFrame: { name: 'the page' }, isDestroyed: () => false };
    BrowserWindow.current = { webContents: from.owner ?? sender };
    connectTerminalViews();
    const [listener] = ipcMain.listeners.get('terminal:views')!;
    listener!({ sender, senderFrame: from.frame ?? sender.mainFrame, ports: [near.port] }, target);
  }

  it('is joined to the broker the target names', async () => {
    const [far, near] = [await broker(), askingWindow()];
    const asked: (string | undefined)[] = [];
    services.endpoint = (target) => {
      asked.push(target);
      return { socket: far.socket, greeting: GREETING, proof: null };
    };
    ask(near, '0123456789ab');
    await far.greeted();
    far.say(`${HELLO}A`);
    await near.until(() => near.got.text() === 'A');
    expect(asked).toEqual(['0123456789ab']);
  });

  it('is over at once where there is no broker to be joined to', async () => {
    const near = askingWindow();
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    services.endpoint = () => {
      throw new Error('"../elsewhere" is not a relay');
    };
    ask(near, '../elsewhere');
    await near.until(() => near.over() > 0);
    expect(String(warned.mock.calls)).toContain('is not a relay');
  });

  it.each([
    ['a frame inside the page', { frame: { name: 'a frame in the page' } }],
    ['a page shown inside a window that is not its own', { owner: { name: "the window's own page" } }],
  ])('is refused to %s', async (_what, from) => {
    const near = askingWindow();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    services.endpoint = () => {
      throw new Error('the broker was looked for');
    };
    ask(near, undefined, from);
    await near.until(() => near.over() > 0);
    expect(String(vi.mocked(console.warn).mock.calls)).toContain('something other than an app window');
  });
});
