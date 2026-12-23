// A tool's connection to the running app, over a real socket: it says the app's token first, and is served nothing until
// it has
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { dial, join, stream } from '@apackdev/link';
import { serveToolApp, type ToolApp } from '../../src/testing/tool-app.ts';
import { clientEnd } from '../../src/transport/client-end.ts';
import { connectToolClient } from '../../src/transport/tool-client.ts';
import { writeApiRuntimeFile } from '../../src/transport/tool-socket.ts';

let appDir: string;
let closing: Array<() => Promise<void> | void>;

beforeEach(() => {
  appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tool-client-'));
  closing = [];
});
afterEach(async () => {
  for (const close of closing.reverse()) await close();
  fs.rmSync(appDir, { recursive: true, force: true });
});

async function runApp(app: Omit<ToolApp, 'appDir'> = {}) {
  const served = await serveToolApp({ appDir, ...app });
  closing.push(served.close);
  return served;
}

/** A connection that says what it likes, and what it heard back */
function rawConnection(address: string) {
  const socket = net.connect(address);
  closing.push(() => void socket.destroy());
  return join(
    dial(stream(socket)),
    clientEnd(() => {}),
  );
}

it('finds the app by its folder, signs in and is answered', async () => {
  await runApp({ answer: (to, name, args) => ({ to, name, args }) });
  await using client = await connectToolClient({ appDir });
  expect(await client.ask('host/packs', 'devReload', { packId: 'demo' })).toEqual({
    to: 'host/packs',
    name: 'devReload',
    args: { packId: 'demo' },
  });
});

it.each([
  ['another token', 'the-other'],
  ['a longer one', 'the-token-and-more'],
  ['none', ''],
])('is refused with %s', async (_name, token) => {
  const { address } = await runApp({ token: 'the-token' });
  await expect(connectToolClient({ socket: address, token })).rejects.toMatchObject({ kind: 'forbidden' });
});

it('is served nothing before it has signed in', async () => {
  const reached: string[] = [];
  const { address } = await runApp({
    answer: (_to, name) => void reached.push(name),
    tell: (_to, event) => void reached.push(String(event)),
    follow: (_feature, view) => {
      reached.push(view);
      return { stop: () => {} };
    },
  });
  const port = rawConnection(address);
  const ends: unknown[] = [];
  port.tell('demo/panel', 'told');
  port.follow(
    'demo/panel',
    'view',
    {},
    () => {},
    (why) => ends.push(why.kind),
  );
  await new Promise<void>((resolve) => {
    port.ask(
      'demo/panel',
      'asked',
      {},
      () => {},
      (outcome) => {
        ends.push(outcome.ok ? 'answered' : outcome.failure.kind);
        resolve();
      },
    );
  });
  expect(ends).toEqual(['forbidden', 'forbidden']);
  expect(reached).toEqual([]);

  // The same connection may still say it, and is then served
  await new Promise<void>((resolve) =>
    port.ask(
      'host/bus',
      'signIn',
      { token: 'the-token' },
      () => {},
      () => resolve(),
    ),
  );
  port.tell('demo/panel', 'told');
  await new Promise<void>((resolve) =>
    port.ask(
      'demo/panel',
      'asked',
      {},
      () => {},
      () => resolve(),
    ),
  );
  expect(reached).toEqual(['told', 'asked']);
});

it('says which app it could not reach, and why', async () => {
  await expect(connectToolClient({ appDir })).rejects.toThrow(/No app is running in .*\(missing\)/);
  writeApiRuntimeFile(appDir, { pid: process.pid });
  await expect(connectToolClient({ appDir })).rejects.toThrow('opens no tool socket');
  await expect(connectToolClient({ socket: path.join(appDir, 'none.sock'), token: 't' })).rejects.toThrow('ENOENT');
});

it('says the app went, when it quits with an ask unanswered or before the sign-in is', async () => {
  const app = await runApp({ answer: () => new Promise(() => {}) });
  const client = await connectToolClient({ appDir });
  const waiting = client.ask('demo/panel', 'forever', {});
  await app.close();
  await expect(waiting).rejects.toMatchObject({ kind: 'disconnected' });
  await expect(client.ask('demo/panel', 'later', {})).rejects.toMatchObject({ kind: 'disconnected' });
  await client.close();

  const address = path.join(appDir, 'reset.sock');
  const reset = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => socket.destroy());
  });
  closing.push(() => new Promise<void>((resolve) => reset.close(() => resolve())));
  await new Promise<void>((resolve) => reset.listen(address, resolve));
  await expect(connectToolClient({ socket: address, token: 't' })).rejects.toMatchObject({ kind: 'disconnected' });
});
