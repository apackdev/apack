// The local tool socket, and the file that says where it is.
//
// Tools on this machine (the CLI, a pack's watcher, a drive session) find a running app through
// `<appDir>/api-runtime.json`, which only the user can read. A production app writes its pid there and opens no
// socket. A development or test one, or one run with `APACK_TOOL_SOCKET=1`, opens a socket in a folder only the user
// can enter and writes its address and a token for this run too, which a connection says first (`sign-in.ts`).
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { writePrivateRuntimeFile } from '../private-file.ts';
import { recordIsStale } from '../process-liveness.ts';
import type { AppEnv } from '@apackdev/sdk/env';

export const API_RUNTIME_FILE_NAME = 'api-runtime.json';

/**
 * macOS caps `AF_UNIX` `sockaddr_un.sun_path` at 104 bytes (including the NUL terminator).
 * Keep generated POSIX socket paths strictly under 100 UTF-8 bytes so long temp/Playwright `appDir`s still bind.
 */
export const MAX_POSIX_SOCKET_PATH_BYTES = 100;

export interface ApiRuntimeRecord {
  readonly pid: number;
  readonly socket?: string;
  readonly token?: string;
}

export type ApiRuntimeReadResult =
  | { readonly status: 'live'; readonly record: ApiRuntimeRecord }
  | { readonly status: 'missing' }
  | { readonly status: 'corrupt' }
  | { readonly status: 'stale'; readonly record: ApiRuntimeRecord };

export interface ToolSocketAddressOptions {
  readonly platform?: NodeJS.Platform;
  readonly tmpDir?: string;
  readonly uid?: number;
  /** Windows-only per-run uniqueness suffix; defaults to 16 random bytes (32 hex chars). */
  readonly nonce?: string;
}

export interface ToolSocketServerOptions extends Pick<ToolSocketAddressOptions, 'platform' | 'tmpDir' | 'uid'> {
  /** Whose tools it is for: the socket's address is made from it, and its `api-runtime.json` says where the socket is */
  readonly appDir: string;
  /** What a connection has to say first, which `api-runtime.json` tells whoever can read it */
  readonly token: string;
  /** Each connection, before anything of it is read */
  readonly onConnection: (socket: net.Socket) => void;
}

export interface ToolSocketServer extends Disposable {
  readonly address: string;
  /** Ends every connection and removes the socket and the file at once; resolves when the server has closed */
  close(): Promise<void>;
}

const errorCode = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** Whether a process running in `appEnv` should bind the local tool socket and publish `{ pid, socket, token }`. */
export function shouldExposeToolSocket(appEnv: AppEnv, env: NodeJS.ProcessEnv = process.env): boolean {
  return appEnv === 'development' || appEnv === 'test' || env.APACK_TOOL_SOCKET === '1';
}

/** Path to `<appDir>/api-runtime.json`. */
export function runtimeFilePath(appDir: string): string {
  return path.join(appDir, API_RUNTIME_FILE_NAME);
}

/** Strictly parses and normalizes an `ApiRuntimeRecord`, returning `undefined` on any schema violation. */
function parseApiRuntimeRecord(raw: unknown): ApiRuntimeRecord | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (key !== 'pid' && key !== 'socket' && key !== 'token') return undefined;
  }

  const { pid, socket, token } = obj;
  if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0) return undefined;

  if (socket === undefined && token === undefined) {
    return { pid };
  }
  if (typeof socket === 'string' && socket.length > 0 && typeof token === 'string' && token.length > 0) {
    return { pid, socket, token };
  }
  return undefined;
}

/**
 * Atomically publishes `<appDir>/api-runtime.json` with mode `0600`.
 * Production runs pass `{ pid }`; dev/test/`APACK_TOOL_SOCKET=1` runs pass `{ pid, socket, token }`.
 */
export function writeApiRuntimeFile(appDir: string, record: ApiRuntimeRecord): void {
  const normalized = parseApiRuntimeRecord(record);
  if (!normalized) {
    throw new Error('Invalid api-runtime.json record: expected positive integer pid and either both non-empty socket & token or neither');
  }
  writePrivateRuntimeFile(runtimeFilePath(appDir), JSON.stringify(normalized));
}

/**
 * Reads and classifies `<appDir>/api-runtime.json`, distinguishing `live`, `missing`, `corrupt`, and `stale`
 * records so diagnostic commands such as `apack doctor` can report stale PIDs separately.
 */
export function inspectApiRuntimeFile(appDir: string): ApiRuntimeReadResult {
  const file = runtimeFilePath(appDir);
  let rawText: string;
  try {
    rawText = fs.readFileSync(file, 'utf-8');
  } catch (error) {
    const code = errorCode(error);
    if (code === 'ENOENT' || code === 'ENOTDIR') return { status: 'missing' };
    return { status: 'corrupt' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { status: 'corrupt' };
  }

  const record = parseApiRuntimeRecord(parsed);
  if (!record) return { status: 'corrupt' };

  if (recordIsStale(file, record.pid)) {
    return { status: 'stale', record };
  }
  return { status: 'live', record };
}

/**
 * Reads the live `<appDir>/api-runtime.json` record, or returns `undefined` when the file is missing,
 * corrupt, or belongs to a dead / pre-boot PID.
 */
export function readApiRuntimeFile(appDir: string): ApiRuntimeRecord | undefined {
  const result = inspectApiRuntimeFile(appDir);
  return result.status === 'live' ? result.record : undefined;
}

/**
 * Removes `<appDir>/api-runtime.json` if present (idempotent).
 * When `onlyIfPid` is provided, skips removal if another live PID has since replaced the file.
 */
export function removeApiRuntimeFile(appDir: string, options?: { readonly onlyIfPid?: number }): void {
  const file = runtimeFilePath(appDir);
  if (options?.onlyIfPid !== undefined) {
    const current = inspectApiRuntimeFile(appDir);
    if (current.status === 'missing') return;
    if (current.status === 'live' && current.record.pid !== options.onlyIfPid) return;
  }
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // Best-effort cleanup during teardown
  }
}

/**
 * Computes a user-private local socket address for `appDir`:
 * - **POSIX:** `<tmpdir>/apack-<uid>/api-<sha256(resolvedAppDir).slice(0,16)>.sock` (strictly `< 100` UTF-8 bytes).
 * - **Windows:** `\\.\pipe\apack-api-<sha256(resolvedAppDir).slice(0,16)>-<16-byte-random-hex>` (unique per run).
 */
export function toolSocketAddress(appDir: string, opts?: ToolSocketAddressOptions): string {
  const resolvedAppDir = path.resolve(appDir);
  const hash = crypto.createHash('sha256').update(resolvedAppDir, 'utf8').digest('hex').slice(0, 16);
  const platform = opts?.platform ?? process.platform;

  if (platform === 'win32') {
    const nonce = opts?.nonce ?? crypto.randomBytes(16).toString('hex');
    if (nonce.length === 0) {
      throw new RangeError('Tool socket Windows pipe nonce must be non-empty');
    }
    return `\\\\.\\pipe\\apack-api-${hash}-${nonce}`;
  }

  const uid = opts?.uid ?? (typeof process.getuid === 'function' ? process.getuid() : 0);
  const buildPosixPath = (baseTmp: string) => path.posix.join(baseTmp, `apack-${uid}`, `api-${hash}.sock`);

  let candidate = buildPosixPath(opts?.tmpDir ?? os.tmpdir());
  if (Buffer.byteLength(candidate, 'utf8') >= MAX_POSIX_SOCKET_PATH_BYTES && opts?.tmpDir === undefined) {
    // Fall back to `/tmp` when a custom TMPDIR would exceed macOS's 104-byte AF_UNIX `sun_path` limit.
    candidate = buildPosixPath('/tmp');
  }
  assertPosixSocketPathLength(candidate);
  return candidate;
}

function assertPosixSocketPathLength(socketPath: string): void {
  const bytes = Buffer.byteLength(socketPath, 'utf8');
  if (bytes >= MAX_POSIX_SOCKET_PATH_BYTES) {
    throw new RangeError(
      `POSIX tool socket path is ${bytes} bytes, exceeding the ${MAX_POSIX_SOCKET_PATH_BYTES - 1}-byte limit: ${socketPath}`,
    );
  }
}

/**
 * Checks whether a live server is currently accepting connections on `socketPath`.
 * Resolves `true` if a connection succeeds (and immediately destroys the probe), `false` on `ECONNREFUSED`/`ENOENT`.
 */
function isPosixSocketAlive(socketPath: string): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    const probe = net.connect(socketPath);
    let settled = false;

    const finish = (alive: boolean, err?: Error) => {
      if (settled) return;
      settled = true;
      probe.removeAllListeners();
      probe.on('error', () => {});
      probe.destroy();
      if (err) reject(err);
      else resolve(alive);
    };

    probe.once('connect', () => finish(true));
    probe.once('error', (err) => {
      const code = errorCode(err);
      if (code === 'ECONNREFUSED' || code === 'ENOENT') {
        finish(false);
      } else {
        finish(false, err);
      }
    });
  });
}

/**
 * Ensures the parent directory of a POSIX socket path is a real directory owned by the current user with `0700`
 * permissions, and removes any stale socket file left by an earlier crashed process.
 */
async function preparePosixSocketPath(socketPath: string): Promise<void> {
  assertPosixSocketPathLength(socketPath);
  const dir = path.dirname(socketPath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

  let dirStat = fs.lstatSync(dir);
  if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
    throw new Error(`Tool socket directory is not a regular directory: ${dir}`);
  }
  const currentUid = typeof process.getuid === 'function' ? process.getuid() : undefined;
  if (currentUid !== undefined && dirStat.uid !== currentUid) {
    throw new Error(`Tool socket directory is owned by uid ${dirStat.uid}, expected ${currentUid}: ${dir}`);
  }
  if ((dirStat.mode & 0o777) !== 0o700) {
    fs.chmodSync(dir, 0o700);
    dirStat = fs.lstatSync(dir);
    if (
      dirStat.isSymbolicLink()
      || !dirStat.isDirectory()
      || (currentUid !== undefined && dirStat.uid !== currentUid)
      || (dirStat.mode & 0o777) !== 0o700
    ) {
      throw new Error(`Failed to enforce 0700 permissions on tool socket directory: ${dir}`);
    }
  }

  let entryStat: fs.Stats | undefined;
  try {
    entryStat = fs.lstatSync(socketPath);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return;
    throw error;
  }

  if (!entryStat.isSocket()) {
    throw new Error(`Refusing to overwrite non-socket entry at ${socketPath}`);
  }
  if (currentUid !== undefined && entryStat.uid !== currentUid) {
    throw new Error(`Refusing to remove socket owned by uid ${entryStat.uid} at ${socketPath}`);
  }

  const alive = await isPosixSocketAlive(socketPath);
  if (alive) {
    throw Object.assign(new Error(`Tool socket is already in use: ${socketPath}`), { code: 'EADDRINUSE' });
  }
  fs.rmSync(socketPath, { force: true });
}

/** Opens the tool socket of `appDir`, and publishes it once it listens */
export async function startToolSocketServer(options: ToolSocketServerOptions): Promise<ToolSocketServer> {
  const { appDir, token, onConnection, ...addressOptions } = options;
  if (!token) throw new Error('The tool socket needs a token');
  const address = toolSocketAddress(appDir, addressOptions);
  const isPosix = (options.platform ?? process.platform) !== 'win32';
  if (isPosix) await preparePosixSocketPath(address);

  const sockets = new Set<net.Socket>();
  let closing: Promise<void> | undefined;
  let bound = false;
  let published = false;

  const server = net.createServer((socket) => {
    // A reset is a close: whoever reads the socket hears that
    socket.on('error', () => {});
    if (closing) {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    onConnection(socket);
  });

  const close = (): Promise<void> => {
    closing ??= new Promise<void>((resolve) => {
      if (server.listening) server.close(() => resolve());
      else resolve();
      for (const socket of sockets) socket.destroy();
      if (isPosix && bound) {
        try {
          fs.rmSync(address, { force: true });
        } catch {
          // The next app to start removes it
        }
      }
      if (published) removeApiRuntimeFile(appDir, { onlyIfPid: process.pid });
    });
    return closing;
  };

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.once('listening', () => {
        server.off('error', reject);
        bound = true;
        resolve();
      });
      server.listen(address);
    });
    if (isPosix) fs.chmodSync(address, 0o600);
    writeApiRuntimeFile(appDir, { pid: process.pid, socket: address, token });
    published = true;
  } catch (error) {
    await close();
    throw error;
  }

  return { address, close, [Symbol.dispose]: () => void close() };
}
