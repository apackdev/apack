// Who can connect to the API, and until when: windows over the ports Electron main hands on, and the tools of the user
// running the app over a socket of theirs. What a connection is then served is the link bus's (`link-bus.spec.ts`).
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { dial, join, port as portTransport, type Port } from '@apackdev/link';
import { createAppBus, createParticipantClaims, HOST } from '@apackdev/host/bus';
import { createPacks, hostDeclaration, hostRegistration } from '@apackdev/host/features';
import { createPackRegistry } from '@apackdev/host/packs';
import { connectToolClient } from '@apackdev/host/transport/tool-client';
import { inspectApiRuntimeFile, readApiRuntimeFile, runtimeFilePath } from '@apackdev/host/transport/tool-socket';
import { createViewHost } from '@apackdev/host/views';
import { bindHost } from '@apackdev/sdk/runtime';
import { _createTestEngine } from '@apackdev/sdk/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLifecycleBridge, type UtilityMessagePort } from '../../src/boot/lifecycle.ts';
import { RootEventEmitter } from '../../src/transport/emitter.ts';
import type { LinkBusDeps } from '../../src/transport/link-bus.ts';
import { startHostTransport, type HostTransportOptions } from '../../src/transport/tool-server.ts';

const isPosix = process.platform !== 'win32';
const undo = new Set<() => Promise<void> | void>();
afterEach(async () => {
  for (const step of [...undo].reverse()) await step();
  undo.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A directory of the case's own. A socket's path has to be short, which the system's own temporary directory's isn't */
function directory(within = os.tmpdir()): string {
  const dir = fs.mkdtempSync(path.join(within, 'apack-ht-'));
  undo.add(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Two ends of a channel as Electron's `MessageChannelMain` gives them: closing either closes both */
function channel(): [UtilityMessagePort, UtilityMessagePort] {
  const ends = [new EventEmitter(), new EventEmitter()] as const;
  let open = true;
  const end = (mine: EventEmitter, other: EventEmitter): UtilityMessagePort => ({
    on: (event, listener) => mine.on(event, listener),
    postMessage: (data) => queueMicrotask(() => open && other.emit('message', { data })),
    start() {},
    close() {
      if (!open) return;
      open = false;
      for (const side of ends) side.emit('close');
    },
  });
  return [end(ends[0], ends[1]), end(ends[1], ends[0])];
}

const nothing: Port = {
  tell: () => {},
  ask: () => () => {},
  follow: () => ({ stop: () => {} }),
};

/** The API's transport over an app that answers every ask with the connection it came from */
async function serve(options: Pick<HostTransportOptions, 'appEnv' | 'env'>, app: Partial<LinkBusDeps> = {}) {
  const appDir = directory();
  const rootEvents = new RootEventEmitter();
  const connections = { started: 0, ended: [] as string[] };
  rootEvents.onConnected(() => void connections.started++);
  rootEvents.onConnectionEnded((client) => connections.ended.push(client));
  // Electron main, on the other side of the utility process's port
  const main = new EventEmitter();
  const lifecycle = createLifecycleBridge({
    on: () => {},
    parentPort: { on: (event, listener) => main.on(event, listener), postMessage: () => {} },
  });
  lifecycle.installShutdownBridge();
  const answering = {
    ask({ client, onDone }: { client?: string; onDone(outcome: { ok: true; value: unknown }): void }) {
      onDone({ ok: true, value: client });
      return () => {};
    },
  };
  const transport = await startHostTransport({
    appDir,
    env: {},
    tmpDir: directory(isPosix ? '/tmp' : os.tmpdir()),
    lifecycle,
    linkBus: {
      packs: () => createPackRegistry({ nativeDeclarations: [] }),
      bus: () => answering as never,
      views: () => createViewHost({ ears: _createTestEngine, packs: createPackRegistry({ nativeDeclarations: [] }) }),
      claims: createParticipantClaims(),
      rootEvents,
      ...app,
    },
    ...options,
  });
  undo.add(() => transport.close());
  const link = (over: Parameters<typeof dial>[0]) => {
    const dialled = dial(over);
    const remote = join(dialled, nothing);
    return {
      ended: new Promise<void>((resolve) => dialled.onEnd(() => resolve())),
      ask: (to = 'memo/memos', name = 'whoAmI', args: object = {}) =>
        new Promise<unknown>((resolve) => void remote.ask(to, name, args, () => {}, resolve)),
    };
  };
  return {
    appDir,
    transport,
    connections,
    /** Main hands on the port of a window that loaded, or loaded again */
    openWindow(windowId: number, generation = 1) {
      const [backend, renderer] = channel();
      main.emit('message', { data: { type: 'window-port', windowId, generation }, ports: [backend] });
      return link(portTransport(renderer));
    },
    /** Main says that a window has closed */
    closeWindow: (windowId: number) => main.emit('message', { data: { type: 'window-gone', windowId } }),
  };
}

describe('the tool socket', () => {
  it.each(['production', 'beta', 'preview'] as const)(
    'is not opened in %s, where a tool learns which process runs the app',
    async (appEnv) => {
      const { appDir, transport } = await serve({ appEnv });
      expect(transport.socket).toBeUndefined();
      expect(readApiRuntimeFile(appDir)).toEqual({ pid: process.pid });
      if (isPosix) expect(fs.statSync(runtimeFilePath(appDir)).mode & 0o777).toBe(0o600);
      await expect(connectToolClient({ appDir })).rejects.toThrow(`The app running as pid ${process.pid} opens no tool socket`);

      await transport.close();
      expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'missing' });
    },
  );

  it.each([
    { appEnv: 'development', env: {} },
    { appEnv: 'test', env: {} },
    { appEnv: 'production', env: { APACK_TOOL_SOCKET: '1' } },
  ] as const)('is the user’s alone, for as long as the app runs, in $appEnv with $env', async (options) => {
    const { appDir, transport, connections } = await serve(options);
    const { socket, token } = readApiRuntimeFile(appDir)!;
    expect(socket).toBe(transport.socket);
    expect(token).toHaveLength(43);
    if (isPosix) {
      expect(fs.statSync(runtimeFilePath(appDir)).mode & 0o777).toBe(0o600);
      expect(fs.statSync(socket!).mode & 0o777).toBe(0o600);
    }

    const first = await connectToolClient({ appDir });
    const second = await connectToolClient({ appDir });
    const ids = [await first.ask<string>('memo/memos', 'whoAmI', {}), await second.ask<string>('memo/memos', 'whoAmI', {})];
    expect(new Set(ids).size).toBe(2);
    expect(ids).toEqual([expect.stringMatching(/^tool:/), expect.stringMatching(/^tool:/)]);
    expect(connections.started).toBe(2);

    await first.close();
    await vi.waitFor(() => expect(connections.ended).toEqual([ids[0]]));
    await transport.close();
    expect(connections.ended).toEqual(ids);
    if (isPosix) expect(fs.existsSync(socket!)).toBe(false);
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'missing' });
    await second.close();
  });

  it('serves nobody who hasn’t the token', async () => {
    const { transport, connections } = await serve({ appEnv: 'development' });
    await expect(connectToolClient({ socket: transport.socket!, token: 'a guess' })).rejects.toMatchObject({ kind: 'forbidden' });
    expect(connections).toEqual({ started: 0, ended: [] });
  });

  it('ends a connection that doesn’t say the token in time, and none that has', async () => {
    const { appDir, transport } = await serve({ appEnv: 'development' });
    await using tool = await connectToolClient({ appDir });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const silent = net.connect(transport.socket!);
    const closed = new Promise<void>((resolve) => silent.once('close', () => resolve()));
    silent.resume();
    // Taken: the time it has to sign in has begun
    while (vi.getTimerCount() === 0) await new Promise((resolve) => setImmediate(resolve));
    vi.advanceTimersByTime(1_999);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1);
    await closed;
    expect(await tool.ask('memo/memos', 'whoAmI', {})).toMatch(/^tool:/);
  });

  it('serves a tool the app’s own features, as a window is', async () => {
    const packs = createPackRegistry({ nativeDeclarations: [hostDeclaration] });
    const engine = _createTestEngine();
    const rootEvents = new RootEventEmitter();
    bindHost({ transport: { rootEvents }, ears: engine, packs, services: {} } as never);
    vi.stubEnv('APACK_ENV', 'test');
    vi.stubEnv('APACK_USER_DATA_DIR', directory());
    packs.registerPack(hostRegistration({ packs: createPacks(packs, { send: (event) => bus.send(event as never) }) }));
    const bus = createAppBus(packs).start();
    undo.add(() => bus.stop());
    const views = createViewHost({ ears: () => engine, packs });
    undo.add(() => views.close());
    const { appDir } = await serve({ appEnv: 'development' }, { packs: () => packs, bus: () => bus, views: () => views, rootEvents });
    await using tool = await connectToolClient({ appDir });

    const shown = await new Promise((resolve) => void tool.port.follow(HOST.packs, 'list', {}, resolve, resolve));
    expect(shown).toMatchObject({ ok: true, value: { packs: [] } });
    await expect(tool.ask(HOST.packs, 'devReload', { packId: 'missing-pack' })).rejects.toMatchObject({
      kind: 'refused',
      message: expect.stringContaining('Pack directory not found'),
    });
    using claim = packs.claimPackOperation('busy-pack');
    expect(claim).not.toBeNull();
    await expect(tool.ask(HOST.packs, 'devReload', { packId: 'busy-pack' })).rejects.toMatchObject({ kind: 'busy' });
  });
});

describe('a window', () => {
  it('is served over the port it is handed until it closes, under an id nobody else has', async () => {
    const { openWindow, closeWindow, connections } = await serve({ appEnv: 'production' });
    const window = openWindow(42);
    const other = openWindow(43);
    const id = await window.ask();
    expect(id).toMatchObject({ ok: true, value: expect.stringMatching(/^window:42:1:/) });
    expect(await other.ask()).toMatchObject({ ok: true, value: expect.stringMatching(/^window:43:1:/) });

    closeWindow(42);
    await window.ended;
    expect(connections.ended).toEqual([(id as { value: string }).value]);
    expect(await other.ask()).toMatchObject({ ok: true });
  });

  // Reloading a window is a new page in it, with or without a new API process behind it
  it.each([1, 2])('that loads again (generation %i) leaves the connection it had for one of its own', async (generation) => {
    const { openWindow, connections } = await serve({ appEnv: 'production' });
    const before = openWindow(7, 1);
    const { value: had } = (await before.ask()) as { value: string };
    const after = openWindow(7, generation);
    await before.ended;
    expect(connections.ended).toEqual([had]);
    const { value: has } = (await after.ask()) as { value: string };
    expect(has).toMatch(new RegExp(`^window:7:${generation}:`));
    expect(has).not.toBe(had);
  });
});
