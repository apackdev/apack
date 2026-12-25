/**
 * One build of a pack at a time (`src/build/build-lock.ts`).
 *
 * The mechanism, the take, the takeover of a dead holder's lock, the release on four interrupts, is
 * `@apackdev/host/exclusive-lock`'s, covered from above by `packages/host/tests/database/write-lock.spec.ts` with real
 * processes, and how a holder's work is told from a stall is `@apackdev/sdk/progress`'s. What is asked here is this
 * caller's policy: where the file sits, that it waits, what it says when the wait is given up, and that the wait is not a
 * wait on itself.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PACK_BUILD_STAGING_DIR } from '@apackdev/host/build/pack-workdir';
import { PackBuildLockHeld, holdPackBuildLock, packBuildLock } from '../../src/build/build-lock.ts';

let root: string;
let holder: ChildProcess | undefined;
afterEach(async () => {
  if (holder?.kill()) await once(holder, 'exit');
  holder = undefined;
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

const pack = (): string => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'build-lock-')));
  return root;
};

/** A lock a *live* process holds, one that does nothing: a dead holder's is taken over */
const heldByAnother = (file: string): number => {
  holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60_000)'], { stdio: 'ignore' });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = { pid: holder.pid, machine: os.hostname(), what: 'apack pack build', since: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(lock));
  return holder.pid!;
};

describe('where the lock sits', () => {
  it('is inside the pack, under the directory every pack ignores', () => {
    expect(path.relative(pack(), packBuildLock(root))).toBe(path.join('.apack', 'build.lock'));
  });

  /**
   * The load-bearing one. A build clears its staging directory before it starts, so a lock *inside* that
   * directory is removed by its own holder and the next arrival takes it while the first is still building —
   * asserted against `PACK_BUILD_STAGING_DIR` rather than by spelling the path, because what matters is the
   * relationship between the two and a case pinning a string passes while that rots.
   */
  it('is not inside the staging directory a build clears first', () => {
    const staged = path.join(pack(), PACK_BUILD_STAGING_DIR);
    const lock = packBuildLock(root);
    expect(lock.startsWith(`${staged}${path.sep}`), `${lock} would be cleared by the build that holds it`).toBe(false);
  });
});

describe('a second build', () => {
  it('takes the lock when nothing holds it, and gives it back', async () => {
    const lock = await holdPackBuildLock(pack(), { what: 'apack pack build' });
    expect(fs.existsSync(packBuildLock(root))).toBe(true);
    lock.release();
    expect(fs.existsSync(packBuildLock(root))).toBe(false);
  });

  it('waits for a running build, and takes the lock once that is done', async () => {
    const file = packBuildLock(pack());
    heldByAnother(file);
    let waitedFor: string | undefined;
    const lock = await holdPackBuildLock(root, {
      what: 'the build after it',
      onWait: (holder) => {
        waitedFor = holder;
        fs.rmSync(file);
      },
    });
    expect(waitedFor, 'a wait that prints nothing reads as a hang').toContain('apack pack build');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).what).toBe('the build after it');
    lock.release();
  });

  it('gives up on a build that does nothing any more, and leaves its lock', async () => {
    const file = packBuildLock(pack());
    const pid = heldByAnother(file);
    await expect(holdPackBuildLock(root, { what: 'apack pack build', idleMs: 400 })).rejects.toThrow(PackBuildLockHeld);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pid).toBe(pid);
  });

  it('cancels a parent waiting for another build without touching its lock', async () => {
    const file = packBuildLock(pack());
    const pid = heldByAnother(file);
    const signal = new AbortController();
    await expect(
      holdPackBuildLock(root, {
        what: 'waiting build',
        signal: signal.signal,
        onWait: () => signal.abort(new Error('Build cancelled')),
      }),
    ).rejects.toThrow('Build cancelled');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).pid).toBe(pid);
  });

  it('names the holder, the pack and the file it is waiting on', async () => {
    const file = packBuildLock(pack());
    heldByAnother(file);
    const err = await holdPackBuildLock(root, { what: 'apack pack build', wait: false }).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(PackBuildLockHeld);
    const { message } = err as PackBuildLockHeld;
    expect(message).toContain(root);
    expect(message).toContain(path.relative(process.cwd(), file));
    expect(message, 'it says what to do when no build is running').toMatch(/delete .* and try again/);
  });

  /**
   * `exclusive-lock.ts` makes non-re-entrancy deliberate, since a lock that succeeds when you already hold it cannot
   * tell you that you hold it twice, and waiting would turn that refusal into spending the whole bound to say it.
   */
  it('does not wait for a lock this process already holds', async () => {
    const held = await holdPackBuildLock(pack(), { what: 'apack pack build' });
    try {
      const onWait = vi.fn();
      await expect(holdPackBuildLock(root, { what: 'a second build', onWait })).rejects.toThrow(PackBuildLockHeld);
      expect(onWait, 'it waited on itself, which cannot succeed, instead of refusing').not.toHaveBeenCalled();
      expect(fs.existsSync(packBuildLock(root)), "the refused take removed the holder's own lock").toBe(true);
    } finally {
      held.release();
    }
  });
});
