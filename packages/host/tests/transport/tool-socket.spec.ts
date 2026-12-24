import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import {
  inspectApiRuntimeFile,
  MAX_POSIX_SOCKET_PATH_BYTES,
  readApiRuntimeFile,
  removeApiRuntimeFile,
  runtimeFilePath,
  shouldExposeToolSocket,
  startToolSocketServer,
  toolSocketAddress,
  writeApiRuntimeFile,
  type ToolSocketServer,
} from '../../src/transport/tool-socket.ts';

const isPosix = process.platform !== 'win32';
const cleanupDirs: string[] = [];
const activeServers: ToolSocketServer[] = [];
const activeSockets: net.Socket[] = [];

function makeTempDir(prefix = 'tool-socket-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

/** Short isolated tmp root under `/tmp` on POSIX so custom `tmpDir` tests stay well under macOS's 104-byte `sun_path` cap. */
function makeShortTmpDir(): string {
  const base = isPosix ? '/tmp' : os.tmpdir();
  const dir = fs.mkdtempSync(path.join(base, 'apack-ts-'));
  cleanupDirs.push(dir);
  return dir;
}

function trackServer(server: ToolSocketServer): ToolSocketServer {
  activeServers.push(server);
  return server;
}

function trackSocket(socket: net.Socket): net.Socket {
  activeSockets.push(socket);
  return socket;
}

function waitForClose(socket: net.Socket): Promise<void> {
  if (socket.destroyed) return Promise.resolve();
  return new Promise<void>((resolve) => {
    socket.on('error', () => {});
    socket.once('close', () => resolve());
  });
}

/** Spawns a short-lived Node process and returns its PID once it has exited. */
async function exitedPid(): Promise<number> {
  const proc = execFileWhileWorking(process.execPath, ['-e', '']);
  await proc;
  return proc.child.pid!;
}

afterEach(async () => {
  for (const socket of activeSockets.splice(0)) {
    socket.on('error', () => {});
    socket.destroy();
  }
  for (const server of activeServers.splice(0)) {
    await server.close();
  }
  for (const dir of cleanupDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('api-runtime.json discovery record', () => {
  it('enables the tool socket only for development, test, or APACK_TOOL_SOCKET=1', () => {
    expect(shouldExposeToolSocket('development', {})).toBe(true);
    expect(shouldExposeToolSocket('test', {})).toBe(true);
    expect(shouldExposeToolSocket('production', {})).toBe(false);
    expect(shouldExposeToolSocket('beta', {})).toBe(false);
    expect(shouldExposeToolSocket('preview', {})).toBe(false);
    expect(shouldExposeToolSocket('production', { APACK_TOOL_SOCKET: '1' })).toBe(true);
    expect(shouldExposeToolSocket('production', { APACK_TOOL_SOCKET: '0' })).toBe(false);
  });

  it('writes 0600 records for production ({ pid }) and dev ({ pid, socket, token }) and reads them back', () => {
    const appDir = makeTempDir();
    const file = runtimeFilePath(appDir);
    expect(file).toBe(path.join(appDir, 'api-runtime.json'));

    writeApiRuntimeFile(appDir, { pid: process.pid });
    if (isPosix) {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toEqual({ pid: process.pid });
    expect(readApiRuntimeFile(appDir)).toEqual({ pid: process.pid });
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'live', record: { pid: process.pid } });

    const devRecord = { pid: process.pid, socket: '/tmp/apack-501/api-0123456789abcdef.sock', token: 'secret-token' };
    writeApiRuntimeFile(appDir, devRecord);
    if (isPosix) {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
    expect(readApiRuntimeFile(appDir)).toEqual(devRecord);
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'live', record: devRecord });
  });

  it('rejects malformed records on write', () => {
    const appDir = makeTempDir();
    expect(() => writeApiRuntimeFile(appDir, { pid: 0 })).toThrow();
    expect(() => writeApiRuntimeFile(appDir, { pid: -5 })).toThrow();
    expect(() => writeApiRuntimeFile(appDir, { pid: process.pid, socket: '/tmp/a.sock' })).toThrow();
    expect(() => writeApiRuntimeFile(appDir, { pid: process.pid, token: 'tok' })).toThrow();
    expect(() => writeApiRuntimeFile(appDir, { pid: process.pid, socket: '', token: 'tok' })).toThrow();
  });

  it('classifies missing, corrupt, and stale-PID records accurately', async () => {
    const appDir = makeTempDir();
    const file = runtimeFilePath(appDir);

    // Missing
    expect(readApiRuntimeFile(appDir)).toBeUndefined();
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'missing' });

    // Corrupt variants
    const corruptPayloads = [
      '',
      'not json',
      'null',
      '[]',
      JSON.stringify({ pid: -1 }),
      JSON.stringify({ pid: 1.5 }),
      JSON.stringify({ pid: process.pid, socket: '/tmp/a.sock' }),
      JSON.stringify({ pid: process.pid, token: 'abc' }),
      JSON.stringify({ pid: process.pid, socket: '/tmp/a.sock', token: 'abc', extra: true }),
    ];
    for (const payload of corruptPayloads) {
      fs.writeFileSync(file, payload, 'utf-8');
      expect(readApiRuntimeFile(appDir), payload).toBeUndefined();
      expect(inspectApiRuntimeFile(appDir), payload).toEqual({ status: 'corrupt' });
    }

    // Stale dead PID
    const deadPid = await exitedPid();
    writeApiRuntimeFile(appDir, { pid: deadPid, socket: '/tmp/dead.sock', token: 'dead-token' });
    expect(readApiRuntimeFile(appDir)).toBeUndefined();
    expect(inspectApiRuntimeFile(appDir)).toEqual({
      status: 'stale',
      record: { pid: deadPid, socket: '/tmp/dead.sock', token: 'dead-token' },
    });

    // Stale pre-boot mtime with live PID
    writeApiRuntimeFile(appDir, { pid: process.pid });
    const preBoot = new Date(Date.now() - os.uptime() * 1000 - 60_000);
    fs.utimesSync(file, preBoot, preBoot);
    expect(readApiRuntimeFile(appDir)).toBeUndefined();
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'stale', record: { pid: process.pid } });
  });

  it('respects onlyIfPid when removing api-runtime.json', () => {
    const appDir = makeTempDir();
    writeApiRuntimeFile(appDir, { pid: process.pid });

    removeApiRuntimeFile(appDir, { onlyIfPid: process.pid + 1 });
    expect(readApiRuntimeFile(appDir)).toEqual({ pid: process.pid });

    removeApiRuntimeFile(appDir, { onlyIfPid: process.pid });
    expect(inspectApiRuntimeFile(appDir)).toEqual({ status: 'missing' });

    // Idempotent when already missing
    expect(() => removeApiRuntimeFile(appDir)).not.toThrow();
  });
});

describe('toolSocketAddress', () => {
  it('keeps POSIX socket paths strictly under 100 bytes even for a 150+ char appDir', () => {
    const longAppDir = path.join(os.tmpdir(), 'apack-e2e-playwright-worker-0', 'a'.repeat(60), 'b'.repeat(60), 'user-data', 'apack');
    expect(longAppDir.length).toBeGreaterThan(150);

    const addr = toolSocketAddress(longAppDir, { platform: 'darwin', uid: 501 });
    expect(Buffer.byteLength(addr, 'utf8')).toBeLessThan(MAX_POSIX_SOCKET_PATH_BYTES);
    expect(addr).toMatch(/\/apack-501\/api-[0-9a-f]{16}\.sock$/);
  });

  it('throws when an explicitly supplied POSIX tmpDir would exceed the sun_path limit', () => {
    const hugeTmp = '/' + 'x'.repeat(80);
    expect(() => toolSocketAddress('/app/dir', { platform: 'darwin', tmpDir: hugeTmp, uid: 501 })).toThrow(RangeError);
  });

  it('generates unique per-run Windows named pipe addresses with stable appDir hash prefix', () => {
    const appDir = '/Users/dev/apack-data/apack';
    const expectedHash = crypto.createHash('sha256').update(path.resolve(appDir), 'utf8').digest('hex').slice(0, 16);

    const pipeA = toolSocketAddress(appDir, { platform: 'win32' });
    const pipeB = toolSocketAddress(appDir, { platform: 'win32' });

    expect(pipeA).toMatch(new RegExp(`^\\\\\\\\\\.\\\\pipe\\\\apack-api-${expectedHash}-[0-9a-f]{32}$`));
    expect(pipeB).toMatch(new RegExp(`^\\\\\\\\\\.\\\\pipe\\\\apack-api-${expectedHash}-[0-9a-f]{32}$`));
    expect(pipeA).not.toBe(pipeB);
  });
});

describe('startToolSocketServer', () => {
  it('enforces POSIX 0700 directory & 0600 socket permissions, binds long appDirs, cleans stale sockets, and cleans up on close()', async () => {
    const shortTmp = makeShortTmpDir();
    const longBase = makeTempDir('playwright-e2e-');
    const longAppDir = path.join(longBase, 'z'.repeat(130), 'apack');
    expect(longAppDir.length).toBeGreaterThan(150);
    fs.mkdirSync(longAppDir, { recursive: true });

    const token = 'perm-secret-token';
    const expectedAddr = toolSocketAddress(longAppDir, { tmpDir: shortTmp });
    expect(Buffer.byteLength(expectedAddr, 'utf8')).toBeLessThan(MAX_POSIX_SOCKET_PATH_BYTES);

    if (isPosix) {
      // Pre-create directory with looser permissions and a genuine orphaned socket file from an exited process
      // to verify both directory permission hardening (0700) and stale socket cleanup before listen().
      const sockDir = path.dirname(expectedAddr);
      fs.mkdirSync(sockDir, { recursive: true, mode: 0o755 });
      fs.chmodSync(sockDir, 0o755);

      await execFileWhileWorking(process.execPath, [
        '-e',
        'const net = require("node:net"); const s = net.createServer(); s.listen(process.argv[1], () => process.exit(0));',
        expectedAddr,
      ]);
      expect(fs.lstatSync(expectedAddr).isSocket()).toBe(true);
    }

    const server = trackServer(
      await startToolSocketServer({
        appDir: longAppDir,
        tmpDir: shortTmp,
        token,
        onConnection: (socket) => {
          trackSocket(socket);
          // Keep connection open until server.close() destroys active sockets
          socket.resume();
        },
      }),
    );

    expect(server.address).toBe(expectedAddr);

    if (isPosix) {
      expect(fs.lstatSync(path.dirname(server.address)).mode & 0o777).toBe(0o700);
      expect(fs.lstatSync(server.address).mode & 0o777).toBe(0o600);
      expect(fs.lstatSync(runtimeFilePath(longAppDir)).mode & 0o777).toBe(0o600);
    }

    // api-runtime.json is live and contains pid, socket, token
    expect(readApiRuntimeFile(longAppDir)).toEqual({
      pid: process.pid,
      socket: server.address,
      token,
    });

    // Starting a second server on the same live socket refuses with EADDRINUSE without removing the first socket
    if (isPosix) {
      await expect(
        startToolSocketServer({
          appDir: longAppDir,
          tmpDir: shortTmp,
          token: 'other',
          onConnection: () => {},
        }),
      ).rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(fs.existsSync(server.address)).toBe(true);
    }

    // Connect a client and keep it open so close() proves active sockets are destroyed cleanly
    const client = trackSocket(net.connect(server.address));
    const clientClosed = waitForClose(client);
    await new Promise((resolve) => client.once('connect', resolve));

    // close() is idempotent, destroys active sockets, and removes both the POSIX socket file and api-runtime.json
    await server.close();
    await server.close();
    await clientClosed;

    if (isPosix) {
      expect(fs.existsSync(server.address)).toBe(false);
    }
    expect(fs.existsSync(runtimeFilePath(longAppDir))).toBe(false);
    expect(readApiRuntimeFile(longAppDir)).toBeUndefined();
  });

  it('refuses to overwrite a non-socket file at the POSIX socket path', async () => {
    if (!isPosix) return;
    const shortTmp = makeShortTmpDir();
    const appDir = makeTempDir('app-nonsock-');
    const addr = toolSocketAddress(appDir, { tmpDir: shortTmp });
    fs.mkdirSync(path.dirname(addr), { recursive: true, mode: 0o700 });
    fs.writeFileSync(addr, 'not a socket', 'utf-8');

    await expect(
      startToolSocketServer({
        appDir,
        tmpDir: shortTmp,
        token: 'tok',
        onConnection: () => {},
      }),
    ).rejects.toThrow(/non-socket/i);
    expect(fs.readFileSync(addr, 'utf-8')).toBe('not a socket');
  });

  it('supports Symbol.dispose cleanup', async () => {
    const shortTmp = makeShortTmpDir();
    const appDir = makeTempDir('app-dispose-');
    let socketAddr = '';
    {
      using server = await startToolSocketServer({
        appDir,
        tmpDir: shortTmp,
        token: 'dispose-token',
        onConnection: () => {},
      });
      socketAddr = server.address;
      expect(readApiRuntimeFile(appDir)).toEqual({ pid: process.pid, socket: socketAddr, token: 'dispose-token' });
    }

    if (isPosix) {
      expect(fs.existsSync(socketAddr)).toBe(false);
    }
    expect(fs.existsSync(runtimeFilePath(appDir))).toBe(false);
  });
});
