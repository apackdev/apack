// Replace whole files atomically. Prepublication refusal preserves the incumbent; a postpublication sync
// failure retains the installed file and reports NOT_DURABLE. Windows privacy relies on the profile's ACLs.
import { errorCode, publishFile, syncFileMeanwhile } from './durable-file.ts';

/** Atomically publish private data and persist it across a crash. */
export function writePrivateFile(filePath: string, contents: string): void {
  publishFile(filePath, contents, { mode: 0o600, durable: true });
}

/**
 * Atomically publish private data at once, and persist it while the process goes on: whoever reads the file finds it as
 * soon as this was called, also when the process ends then. Only a power cut before the promise settles can lose it.
 */
export async function writePrivateFileMeanwhile(filePath: string, contents: string): Promise<void> {
  publishFile(filePath, contents, { mode: 0o600, durable: false });
  try {
    await syncFileMeanwhile(filePath);
  } catch (error) {
    // Removed since, which leaves nothing to persist
    if (errorCode(error) !== 'ENOENT') throw error;
  }
}

/** Publish reconstructable live-process metadata atomically, without requesting crash durability. */
export function writePrivateRuntimeFile(filePath: string, contents: string): void {
  publishFile(filePath, contents, { mode: 0o600, durable: false });
}
