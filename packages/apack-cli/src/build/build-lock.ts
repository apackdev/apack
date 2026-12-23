// One writer or long reader of a pack's `dist` at a time: where the lock file sits, what a refusal says and how a second
// arrival waits. The lock itself is `@apackdev/host/exclusive-lock`'s.
//
// Two builds of one pack stage into the same directory and each clears it before it starts, so unguarded the second
// would wipe the first's half-written tree and both rename something over `dist`. `apack pack export` takes the lock too:
// staging an archive copies `dist` file by file, and a build renaming that tree mid-copy would give an archive holding
// half of two builds.
//
// A second arrival waits, for as long as the holder works, rather than being refused: two builds are both correct one
// after the other, and the second builds the sources as they are when it starts.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { holdExclusiveLockWaiting, readLock, type ExclusiveLock, type HolderWatchOptions } from '@apackdev/host/exclusive-lock';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';

/**
 * The lock file. In the pack's working directory, which every pack ignores, and beside the staging directory rather than
 * in it: a build clears that one as its first act, which would remove its own lock.
 */
export const packBuildLock = (packRoot: string): string => path.join(packRoot, PACK_WORK_DIR, 'build.lock');

/** Thrown when another build of this pack holds the lock and stopped working while it did */
export class PackBuildLockHeld extends Error {
  readonly holder: string;
  constructor(holder: string, packRoot: string) {
    const lock = path.relative(process.cwd(), packBuildLock(packRoot));
    super(
      `Another build of the pack at ${packRoot} holds ${lock}:\n  ${holder}\n`
        + `Two builds at once would overwrite each other. If none is running, delete ${lock} and try again.`,
    );
    this.holder = holder;
  }
}

export interface PackBuildLockOptions {
  /** What the holder is doing, for the message the next arrival reads */
  what: string;
  signal?: AbortSignal;
  /** Whether to wait for a running build at all; without it a held lock is refused at once */
  wait?: boolean;
  onWait?: (holder: string) => void;
  idleMs?: HolderWatchOptions['idleMs'];
  readWork?: HolderWatchOptions['readWork'];
  /** The clock a wait is counted on, which a spec replaces: a case that waits on real time is a guess about duration */
  now?: () => number;
  pause?: (ms: number) => Promise<void>;
}

/** Removes the lock a build left when it was killed, for the process that started it and saw it end */
export function clearBuildLockOf(packRoot: string, pid: number): void {
  const file = packBuildLock(packRoot);
  if (readLock(file)?.pid === pid) fs.rmSync(file, { force: true });
}

/** Takes the pack's build lock, once the build that holds it is done. A lock this process holds already is refused at once */
export async function holdPackBuildLock(
  packRoot: string,
  { signal, pause = (ms) => delay(ms, undefined, { signal }), wait = true, ...options }: PackBuildLockOptions,
): Promise<ExclusiveLock> {
  signal?.throwIfAborted();
  return holdExclusiveLockWaiting({
    file: packBuildLock(packRoot),
    wait,
    // A build runs modules of the pack, and one that never returns would keep every signal waiting: neither Ctrl-C nor
    // closing the terminal would end it. So a signal ends a build where it is, and the next one clears up after it.
    releaseOnSignal: false,
    refuse: (holder) => new PackBuildLockHeld(holder, packRoot),
    pause: async (ms) => {
      signal?.throwIfAborted();
      await pause(ms);
      signal?.throwIfAborted();
    },
    ...options,
  });
}
