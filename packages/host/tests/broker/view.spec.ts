// What a window may say on its connection to a terminal broker (`src/broker/view.ts`): what a view of a session says, and
// nothing else. The window's end is `TerminalClient`, through which a window speaks in the app too.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  encodeFrame,
  FrameDecoder,
  MsgType,
  SubFlags,
  TerminalClient,
  type ByteStream,
  type FrameUpdate,
  type SpawnSpec,
} from '@apackdev/terminal-view';
import { settles } from '@apackdev/sdk/testing/waiting';
import { reachBroker, type OwnBroker } from '../../src/broker/connection.ts';
import { connectView } from '../../src/broker/view.ts';
import { findBrokerBinary } from '../../src/services/terminal.ts';
import { proven, scriptedBroker } from '../_support/scripted-broker.ts';

const BINARY = findBrokerBinary() ?? '';

/** Every message a client may send once it was greeted, by its name */
const MESSAGES = (Object.keys(MsgType) as Array<keyof typeof MsgType>).filter(
  (name) => MsgType[name] < MsgType.HELLO_OK && name !== 'HELLO' && name !== 'AUTH_PROOF',
);

/** Those that a view sends: all of them in the life of one below, and each of the others ends the connection */
const FROM_A_VIEW: ReadonlyArray<keyof typeof MsgType> = [
  'ATTACH',
  'DETACH',
  'FRAME_ACK',
  'VIEWPORT_HINT',
  'KEY',
  'TEXT',
  'POINTER',
  'FOCUS',
  'PASTE',
  'FETCH_ROWS',
  'WORD_AT',
  'LINE_AT',
  'TEXT_OF',
  'TEXT_OF_RECT',
  'SET_SEARCH',
  'COMMANDS',
  'COMMAND_OUTPUT',
  'IMAGES',
  'GET_IMAGE_BLOB',
];

let ends: Array<() => unknown> = [];
let broker: OwnBroker;
beforeEach(() => {
  const directory = mkdtempSync(path.join(tmpdir(), 'view-'));
  ends.push(() => rmSync(directory, { recursive: true, force: true }));
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\apack-${path.basename(directory)}` : path.join(directory, 'b.sock');
  broker = { binary: BINARY, socket, key: 'the-key' };
});
afterEach(async () => {
  for (const end of ends.reverse()) await end();
  ends = [];
});

const SHELL: SpawnSpec = {
  argv: ['/bin/sh'],
  cwd: null,
  env: [],
  size: { cols: 80, rows: 24 },
  cellPx: { width: 8, height: 16 },
  scrollbackLimit: 0,
  marksKey: null,
  resizePolicy: 'minFit',
  recordDir: null,
  restoreFrom: null,
  imageFiles: false,
  kept: false,
};

/** The app's own connection to the broker, and a shell on it, which `first` was done before */
async function shell(first = ':') {
  const { client } = await reachBroker(broker);
  ends.push(() => client.close());
  const { session } = await client.spawn({ ...SHELL, argv: ['/bin/sh', '-c', `${first}; exec /bin/sh`] });
  return { client, session };
}

/** A window joined to the broker: its end of the connection, as its page has it */
async function window() {
  const heard = new Set<(bytes: Uint8Array) => void>();
  const told = new Set<() => void>();
  let isOver = false;
  const joined = await connectView(broker, {
    bytes: (bytes) => heard.forEach((listener) => listener(bytes)),
    closed() {
      isOver = true;
      told.forEach((listener) => listener());
    },
  });
  ends.push(() => joined.close());
  const on = <T>(listeners: Set<T>, listener: T) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const stream: ByteStream = {
    write: (bytes) => joined.send(bytes, () => {}),
    onData: (listener) => on(heard, listener),
    onClose: (listener) => on(told, listener),
    close: () => joined.close(),
  };
  return { stream, isOver: () => isOver };
}

/** Prints a command as a shell marks one, with a picture of one pixel in what it put out */
const PAINTS =
  "printf '\\033]133;A\\007$ \\033]133;B\\007paint\\033]133;C\\007\\r\\na needle\\r\\n\\033_Ga=T,f=32,s=1,v=1;/wAA/w==\\033\\\\\\r\\n\\033]133;D;0\\007'";

// What it draws is a shell's, which Windows has none of
describe.skipIf(!BINARY || process.platform === 'win32')('a window on a session', () => {
  it('lives the whole life of a view: it looks, types, sizes, scrolls, searches, copies and leaves', async () => {
    const { session } = await shell(PAINTS);
    const { stream, isOver } = await window();
    const said = new Set<number>();
    const decoder = new FrameDecoder();
    const client = await TerminalClient.connect({
      ...stream,
      write(bytes) {
        for (const frame of decoder.push(bytes)) if (frame.kind === 'frame') said.add(frame.header.msgType);
        stream.write(bytes);
      },
    });
    const viewport = { size: { cols: 80, rows: 24 }, cellPx: { width: 8, height: 16 }, visible: true, focused: true };
    const source = await client.attachSession(session, { initialViewport: viewport });
    let last: FrameUpdate | undefined;
    source.subscribe({ onFrame: (frame) => (last = frame), onSearchMatches() {}, onSearchDelta() {} });
    /** The line that `text` is on, once it was drawn */
    const lineOf = (text: string) =>
      settles(async () => {
        const rows = await source.fetchRows(last!.epoch, 0, last!.firstActiveLine + last!.size.rows);
        const row = rows.find((one) => one.text.includes(text));
        if (!row) throw new Error(`${JSON.stringify(text)} is not on the screen: ${JSON.stringify(rows.map((one) => one.text))}`);
        return row.line;
      });

    // Sized
    source.sendViewportHint({ ...viewport, size: { cols: 100, rows: 30 } });
    await settles(() => expect(last?.size).toEqual({ cols: 100, rows: 30 }));
    // Typed at, with a key, by pointer and by paste, with the question before one that would run something
    source.sendFocus(true);
    source.sendText('echo t$((1+1))d');
    source.sendKey({ code: 'Enter', action: 'press', modifiers: 0, text: '', unshiftedCodepoint: 0, composed: false });
    await lineOf('t2d');
    source.sendPointer({ action: 'press', button: 0, modifiers: 0, xPx: 1, yPx: 1, cellPx: viewport.cellPx });
    expect(await source.paste('echo p$((1+1))d\n')).toBe('unsafe');
    expect(await source.paste('echo p$((1+1))d\n', true)).toBe('pasted');
    await lineOf('p2d');
    // Read
    const line = await lineOf('a needle');
    const { epoch } = last!;
    const word = await source.wordAt(epoch, { line, col: 3 });
    expect(word && (await source.textOf(epoch, word))).toBe('needle');
    const whole = await source.lineAt(epoch, line);
    expect(whole && (await source.textOfRect(epoch, whole))).toContain('a needle');
    expect((await source.setSearch('needle', true)).matches.map(({ start }) => start)).toEqual([{ line, col: 2 }]);
    const [painted] = await source.commands();
    expect(await source.commandOutput(painted!.id)).toContain('a needle');
    const [picture] = (await source.images()).placements;
    expect((await source.getImageBlob(picture!.blob)).bytes.length).toBeGreaterThan(0);
    // And left
    source.dispose();
    expect(isOver(), 'the connection was ended over something a view does').toBe(false);
    client.close();
    await settles(() => expect(isOver()).toBe(true));

    expect(said).toEqual(new Set([MsgType.HELLO, ...FROM_A_VIEW.map((name) => MsgType[name])]));
  });

  it('starts nothing: its connection is over, and the broker heard nothing of it', async () => {
    const { client: app, session } = await shell();
    const { stream, isOver } = await window();
    const client = await TerminalClient.connect(stream);

    await expect(client.spawn(SHELL)).rejects.toThrow();

    expect(isOver()).toBe(true);
    expect((await app.listSessions()).map(({ id }) => id)).toEqual([session]);
  });

  it("takes no session's raw output, with which it could also hold its program up", async () => {
    const { session } = await shell();
    const { stream, isOver } = await window();
    const client = await TerminalClient.connect(stream);

    await expect(client.attachSession(session, { flags: SubFlags.VIEW | SubFlags.RAW_OUTPUT, onRawOutput() {} })).rejects.toThrow();
    expect(isOver()).toBe(true);
  });
});

describe('a window on a broker', () => {
  const listens = async (key: string) => {
    const scripted = await scriptedBroker(
      broker.socket,
      proven(key, () => undefined),
    );
    ends.push(() => scripted.close());
    return scripted;
  };

  it.each(MESSAGES.filter((name) => !FROM_A_VIEW.includes(name)))('is cut off when it says %s', async (name) => {
    const scripted = await listens(broker.key!);
    const { stream, isOver } = await window();
    await TerminalClient.connect(stream);

    stream.write(encodeFrame(0, MsgType[name], 9, new Uint8Array()));

    await settles(() => expect(isOver()).toBe(true));
    expect(scripted.sent, 'the broker was told').toEqual(['HELLO', 'AUTH_PROOF']);
  });

  it('is cut off when it says something before its greeting, or what is no message at all', async () => {
    const scripted = await listens(broker.key!);
    for (const bytes of [encodeFrame(1, MsgType.TEXT, 0, new Uint8Array([1, 0x61])), new TextEncoder().encode('{"kind":"hello"}\n')]) {
      const { stream, isOver } = await window();
      stream.write(bytes);
      await settles(() => expect(isOver()).toBe(true));
    }
    expect(new Set(scripted.sent)).toEqual(new Set(['HELLO', 'AUTH_PROOF']));
  });

  it('gets its messages through in whatever pieces they come, each piece answered for once it is taken', async () => {
    const scripted = await listens(broker.key!);
    const heard: Uint8Array[] = [];
    const joined = await connectView(broker, { bytes: (bytes) => heard.push(bytes), closed() {} });
    ends.push(() => joined.close());
    const hello = encodeFrame(0, MsgType.HELLO, 1, new Uint8Array());
    const text = encodeFrame(1, MsgType.TEXT, 0, new Uint8Array([1, 0x61]));
    const all = Buffer.concat([hello, text]);

    let taken = 0;
    for (const byte of all) joined.send(Uint8Array.of(byte), () => (taken += 1));

    await settles(() => expect(taken).toBe(all.length));
    await settles(() => expect(scripted.sent).toEqual(['HELLO', 'AUTH_PROOF', 'TEXT']));
    expect(heard, 'its greeting was answered once').toHaveLength(1);
  });

  it('is joined to none that is not there, or cannot prove itself', async () => {
    await expect(window()).rejects.toThrow(/No terminal broker answers at/);

    await listens('another-key');
    await expect(window()).rejects.toThrow(/couldn't prove/);
  });
});
