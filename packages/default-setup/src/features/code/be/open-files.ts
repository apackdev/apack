// Whether a file is still what an editor shows of it: git, a terminal or an agent may write it at any time.
//
// **An event says to look; the file says what happened.** Whoever waits says which version of the file it has, and is
// answered once another is there. So a change made before the wait began is found too, and an event for nothing is nothing.
import type { Stats } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createLogger } from '@apackdev/sdk/logger';
import { watch } from 'chokidar';

const logger = createLogger('open-files');

/** How long a file must go quiet before it is looked at, so a save written in pieces is one change */
const QUIET_MS = 100;

/** Which file it is, when it was written and how long it is, which tell one version of it from another */
export const versionOf = ({ ino, mtimeMs, size }: Stats): string => `${ino} ${mtimeMs} ${size}`;

/** What looks at each file somebody waits for */
const looks = new Set<() => void>();

/** Looks at every file somebody waits for: for when files may have been written that no event told of */
export function checkOpenFiles(): void {
  for (const look of looks) look();
}

/**
 * Waits until the file is another version than the one given, and answers which. A file that is gone is waited for until
 * it is back. It is watched on its own, whatever folder it is in: one git ignores is watched like any other, and no tree
 * is walked for it.
 */
export async function otherVersion(file: string, version: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const look = () => {
    stat(file).then(
      (stats) => {
        const now = versionOf(stats);
        if (now !== version) resolve(now);
      },
      () => {},
    );
  };
  let quiet: NodeJS.Timeout | undefined;
  const watcher = watch(file, {
    ignoreInitial: true,
    followSymlinks: false,
    // One descriptor for the file rather than the platform's events of its folder
    useFsEvents: false,
  })
    .on('all', () => {
      clearTimeout(quiet);
      quiet = setTimeout(look, QUIET_MS);
    })
    // What is written before the watch stands is what it takes the file to have been, and tells of to no one
    .on('ready', look)
    .on('error', (error) => logger.warn('A file could not be watched', { file, error: error.message }));
  const stop = () => reject(signal.reason);
  signal.addEventListener('abort', stop);
  looks.add(look);
  look();
  try {
    return await promise;
  } finally {
    signal.removeEventListener('abort', stop);
    looks.delete(look);
    clearTimeout(quiet);
    await watcher.close();
  }
}
