// Persist what a caller is about to answer for: a whole file replaced atomically, a tree's files and
// directories, and a directory's entries after a rename. A rename alone is atomic against a crash of this
// process and promises nothing against a power loss: until the bytes and the directory entry reach the disk,
// the old file, an empty one or no file at all can come back.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const isWindows = () => process.platform === 'win32';

/** Errors Windows gives a rename while another process (an antivirus, an indexer) briefly holds the file */
const TRANSIENT_RENAME_ERRORS = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_ATTEMPTS = 10;

export const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** `fs.renameSync` of a file or a folder, retried while Windows reports it briefly held by another process */
export function renameRetrying(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (!isWindows() || attempt === RENAME_ATTEMPTS || !TRANSIENT_RENAME_ERRORS.has(errorCode(error) ?? '')) throw error;
      sleepSync(attempt * 10);
    }
  }
}

/** Whether there is something at `file`, a link to nothing too. Only absence says no: what can't be looked at throws */
export function entryExists(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return false;
    throw error;
  }
}

/** Persist a directory's entries: what was created, renamed or removed in it. Windows flushes need a writable handle. */
export function syncDirectory(dir: string): void {
  const fd = fs.openSync(dir, isWindows() ? 'r+' : 'r');
  try {
    fs.fsyncSync(fd);
  } catch (error) {
    // File systems that can't sync a directory
    if (isWindows() || (errorCode(error) !== 'EINVAL' && errorCode(error) !== 'ENOTSUP')) throw error;
  } finally {
    fs.closeSync(fd);
  }
}

function syncFile(file: string): void {
  const fd = fs.openSync(file, isWindows() ? 'r+' : 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Persist every regular file and directory under `root`, `root` included, deepest first, so a tree copied
 * into place is whole on disk before anything answers for it. Symbolic links are neither followed nor
 * synced: nothing that needs this holds one, and the pack layout refuses them.
 */
export function syncTree(root: string): void {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const child = path.join(root, entry.name);
    if (entry.isDirectory()) syncTree(child);
    else if (entry.isFile()) syncFile(child);
  }
  syncDirectory(root);
}

/** `syncTree` of a tree of any size: the process goes on with its other work between the files */
export async function syncTreeMeanwhile(root: string): Promise<void> {
  for (const entry of await fsp.readdir(root, { withFileTypes: true })) {
    const child = path.join(root, entry.name);
    if (entry.isDirectory()) await syncTreeMeanwhile(child);
    else if (entry.isFile()) await syncFileMeanwhile(child);
  }
  syncDirectory(root);
}

/** Persist a file while the process goes on with its other work */
export async function syncFileMeanwhile(file: string): Promise<void> {
  let handle: fsp.FileHandle;
  try {
    handle = await fsp.open(file, isWindows() ? 'r+' : 'r');
  } catch (error) {
    // Windows flushes only what may be written to, which a copy of a read-only file may not
    if (isWindows() && errorCode(error) === 'EPERM') return;
    throw error;
  }
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export interface PublishFileOptions {
  /** The new file's mode, before the umask; 0o600 for a file only the user should read */
  mode?: number;
  /** Persist the file and its directory entry before returning */
  durable: boolean;
  /** Atomically refuse an existing destination, even if another writer creates it during the write */
  exclusive?: boolean;
}

/**
 * Replace `filePath` with `contents` atomically: a unique temporary, written whole, renamed over it.
 *
 * A refusal before the rename leaves the incumbent and no temporary. With `durable`, the bytes are synced
 * before the rename and the directory after it; a directory sync that fails after the rename throws
 * `NOT_DURABLE` with `publishedPath`, since the new file is in place and only its persistence is unconfirmed.
 */
export function publishFile(filePath: string, contents: string, { mode = 0o666, durable, exclusive }: PublishFileOptions): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  // Unique per write, so concurrent writers never share one
  const temporary = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    const fd = fs.openSync(temporary, 'wx', mode);
    try {
      const bytes = Buffer.from(contents);
      let offset = 0;
      while (offset < bytes.byteLength) {
        const written = fs.writeSync(fd, bytes, offset, Math.min(65536, bytes.byteLength - offset));
        if (written < 1) throw Object.assign(new Error('File write made no progress'), { code: 'EIO' });
        offset += written;
      }
      if (durable) fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (exclusive) {
      // A link publishes the synced inode only if the destination is free. Neither a probe followed
      // by rename nor writing at the final path protects concurrent readers and writers.
      fs.linkSync(temporary, filePath);
      try {
        fs.unlinkSync(temporary);
      } catch {
        /* harmless second name, swept at boot */
      }
    } else {
      renameRetrying(temporary, filePath);
    }
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], 'File installation and temporary cleanup failed', { cause: error });
    }
    throw error;
  }
  if (!durable) return;
  try {
    syncDirectory(dir);
  } catch (cause) {
    throw Object.assign(new Error(`File was installed but its directory sync failed: ${errorMessage(cause)}`, { cause }), {
      code: 'NOT_DURABLE',
      publishedPath: filePath,
    });
  }
}

/** Remove `filePath` and persist its removal; a file already gone is removed. */
export function removeFileDurably(filePath: string): void {
  fs.rmSync(filePath, { force: true });
  try {
    syncDirectory(path.dirname(filePath));
  } catch (cause) {
    throw Object.assign(new Error(`File was removed but its directory sync failed: ${errorMessage(cause)}`, { cause }), {
      code: 'NOT_DURABLE',
      removedPath: filePath,
    });
  }
}
