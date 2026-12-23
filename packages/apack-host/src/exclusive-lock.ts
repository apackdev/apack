// One writer at a time, for work that changes files two processes would otherwise interleave on.
//
// The mechanism, not the policy: what the lock file is called and what the refusal says belong to whoever takes
// it. `database/write-lock.ts` is one caller (a tool changing a data dir's database), a pack's build another (two of
// them writing one pack's `src/__generated__/` and `dist/` would leave files of both).
//
// A check followed by a write cannot do this: every racer reads "nothing holds it" and then writes in turn. The
// create *is* the acquisition (`wx`, `O_EXCL`), and a lock whose holder has exited is taken over.
import * as fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { lockIsHeld, sameWriter } from './process-liveness.ts';
// By path: the chain's own runner takes its lock through this module before any package is built, and
// `@apackdev/sdk` resolves to its `dist` outside a host build
import { IDLE_MS, pollWhileWorking, processWork } from '../../apack-sdk/src/progress.ts';

/**
 * What the file holds. `pid` answers the question the lock exists to ask, "is the holder still running";
 * `machine` says whether that pid is this machine's to check, since a pid from another host means nothing
 * against this one's process table. A file missing either can't be resolved, and an unresolved lock counts as held.
 */
export interface LockFile {
  pid: number;
  machine: string;
  /** What the holder is doing, for the message the next arrival sees */
  what: string;
  since: string;
  /** New claims identify this acquisition, independently of PID reuse or timestamp granularity. */
  token?: string;
}

/**
 * The interruptions a release can be hung on. `SIGBREAK` is Ctrl-Break, and Windows only: registering a listener
 * for it is harmless where it doesn't exist, and without it that key leaves the lock behind.
 *
 * What none of them reach is an unconditional end — `SIGKILL`, `taskkill /F`, power loss. There the file stays and
 * the next holder takes it over, or the user removes it; an advisory lock is what would close that
 * (docs/goals/goal-write-lock-advisory.md).
 */
export const INTERRUPTS = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const satisfies readonly NodeJS.Signals[];

export function readLock(file: string): LockFile | null {
  try {
    const held = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<LockFile>;
    if (typeof held.pid !== 'number' || typeof held.machine !== 'string') return null;
    return {
      pid: held.pid,
      machine: held.machine,
      what: String(held.what ?? 'a tool'),
      since: String(held.since ?? ''),
      ...(typeof held.token === 'string' ? { token: held.token } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Creates the lock with this process's details, or reports that the file is already there.
 *
 * `wx` is `O_EXCL`: the create *is* the acquisition, so two arriving together cannot both get it.
 */
function takeLock(file: string, mine: LockFile): boolean {
  let fd: number;
  try {
    fd = fs.openSync(file, 'wx');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  }
  using cleanup = new DisposableStack();
  cleanup.defer(() => fs.closeSync(fd));
  fs.writeFileSync(fd, JSON.stringify(mine));
  return true;
}

/**
 * Who holds `file` right now, described, or `null` when nobody does: a lock whose process has exited doesn't count.
 * Two cases can't be resolved and count as held: a lock this version can't read, and one naming another machine,
 * whose pid means nothing here.
 *
 * `lockIsHeld` errs toward held, which means a lock whose pid this boot reassigned keeps the next arrival out until
 * someone deletes it. Releasing on interrupt makes that rare to begin with.
 */
export function findLockHolder(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  const held = readLock(file);
  if (!held) return "a tool whose lock can't be read";
  if (held.machine !== os.hostname()) return `${held.what} on ${held.machine}`;
  return lockIsHeld(held.pid) ? `${held.what} (pid ${held.pid})` : null;
}

/** A lock held; `release()` and `[Symbol.dispose]()` are safe to call more than once */
export interface ExclusiveLock extends Disposable {
  release(): void;
}

/**
 * Takes `file` for the duration of some work, or throws `refuse(holder)`. A lock left by a process that has exited
 * is taken over. The caller releases it, whatever happens.
 *
 * One holder, with no re-entrancy: a second take in this process is refused like any other, naming this pid. That
 * is deliberate — nothing nests today (the build takes this only through code generation, once), and a lock that
 * quietly succeeds when you already hold it is a lock that cannot tell you that you hold it twice.
 */
export function holdExclusiveLock(options: {
  file: string;
  what: string;
  refuse: (holder: string) => Error;
  /**
   * Whether an interrupted holder removes its lock on the way out, as it does by default. That takes a listener, and a
   * signal with a listener ends nothing until the process is next idle. `false` leaves the signal to end the process
   * wherever it is, for work that may never be idle, and the lock to whoever comes next.
   */
  releaseOnSignal?: boolean;
}): ExclusiveLock {
  const { file, what, refuse, releaseOnSignal = true } = options;
  const interrupts = releaseOnSignal ? INTERRUPTS : [];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let released = false,
    acquired = false;
  const mine: LockFile = {
    pid: process.pid,
    machine: os.hostname(),
    what,
    since: new Date().toISOString(),
    token: randomBytes(16).toString('hex'),
  };
  const release = () => {
    if (released) return;
    released = true;
    // Nothing left to do on the way out; without this a process taking many locks in turn piles up listeners
    process.off('exit', release);
    for (const signal of interrupts) process.off(signal, onInterrupt);
    // A refused acquisition owns no file. A later acquisition in this PID may also have replaced ours.
    if (acquired && readLock(file)?.token === mine.token) fs.rmSync(file, { force: true });
  };
  /**
   * Node runs no `exit` handler for a signal, so without this Ctrl-C leaves the lock behind and the next reader has
   * to work out that its holder is gone. Re-raising after releasing keeps the caller's view of how it ended.
   */
  function onInterrupt(signal: NodeJS.Signals): void {
    release();
    process.kill(process.pid, signal);
  }
  using unwind = new DisposableStack();
  unwind.defer(release);
  // Before the lock exists, not after: a process descheduled between writing the file and getting here would be
  // killed by the default disposition and leave the lock behind — the very thing these handlers are for.
  process.once('exit', release);
  for (const signal of interrupts) process.once(signal, onInterrupt);

  acquired = takeLock(file, mine);
  if (!acquired) {
    const leftover = readLock(file);
    const holder = findLockHolder(file);
    if (holder) throw refuse(holder);
    // A lock a killed process left behind. Removing it and creating ours are two steps, so a racer that also
    // judged it stale can take it between them — narrow, and the one window `wx` cannot close, because a file's
    // existence carries no liveness. Re-read first, so this removes the leftover it judged.
    if (sameWriter(readLock(file), leftover)) fs.rmSync(file, { force: true });
    acquired = takeLock(file, mine);
    if (!acquired) throw refuse(findLockHolder(file) ?? 'another tool that took it first');
  }
  unwind.move();
  return { release, [Symbol.dispose]: release };
}

/**
 * `holdExclusiveLock`, waiting for a held lock when `wait` is set, for as long as its holder works. It is refused once the
 * process the lock names has done nothing for `idleMs`: a holder that is only slow, on a busy machine, is waited for. That is
 * half of what a check here may do nothing for, since a waiter does nothing itself and would be ended just as it gave up.
 *
 * The take is what is tried again, never a look and then a take: the create is the test, so of two that arrive together
 * one loses and waits for the other. A lock this process holds is refused at once, since waiting for oneself never ends.
 */
export async function holdExclusiveLockWaiting(options: {
  file: string;
  what: string;
  refuse: (holder: string, waited: boolean) => Error;
  /** Whether to wait for a held lock at all: without it, a held lock is refused at once */
  wait: boolean;
  /** Told once that it waits, since a wait that prints nothing reads as a hang */
  onWait?: (holder: string) => void;
  /** Ends the wait, with the signal's own reason */
  signal?: AbortSignal;
  idleMs?: number;
  /** As `holdExclusiveLock` takes it */
  releaseOnSignal?: boolean;
}): Promise<ExclusiveLock> {
  const { file, what, refuse, wait, onWait, signal, idleMs = IDLE_MS / 2, releaseOnSignal } = options;
  let waited = false;
  for (;;) {
    const holder = readLock(file);
    const here = holder?.machine === os.hostname();
    if (here && holder?.pid === process.pid) throw refuse(findLockHolder(file) ?? holder.what, waited);
    try {
      return holdExclusiveLock({ file, what, refuse: (by) => refuse(by, waited), releaseOnSignal });
    } catch (refused) {
      const by = findLockHolder(file);
      if (!wait || by === null) throw refused;
      if (!waited) onWait?.(by);
      waited = true;
      // Whoever takes it next is another holder, watched from its own start
      const over = () => (signal?.aborted || findLockHolder(file) === null || !sameWriter(readLock(file), holder) ? true : undefined);
      await pollWhileWorking(over, { what: '', work: processWork(here ? holder?.pid : undefined), pollMs: 500, idleMs }).catch(() => {
        throw refused;
      });
      signal?.throwIfAborted();
    }
  }
}
