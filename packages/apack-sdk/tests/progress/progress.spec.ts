import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _describeProcesses,
  _listProcesses,
  _parseListing,
  _treeOf,
  answerWhileWorking,
  execFileWhileWorking,
  IDLE_MS,
  pollWhileWorking,
  processWork,
  watchWork,
  type ListedProcess,
  type WatchOptions,
  type Work,
} from '../../src/progress.ts';
import { settles } from '../../src/testing/waiting.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A party that does what a case says it does, and what its watch said of it */
function watched(options: Partial<WatchOptions> = {}) {
  const party: Work & { ms: number; heldBy?: string } = { ms: 0 };
  const refused = vi.fn<(why: string) => void>();
  const watch = watchWork({ work: async () => ({ ...party }), onRefused: refused, ...options });
  return { party, refused, watch };
}

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('a party that is watched', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('is given up on once it has done nothing for the whole window, and told of once', async () => {
    const { refused } = watched();
    await pass(IDLE_MS - 1);
    expect(refused).not.toHaveBeenCalled();
    await pass(1);
    expect(refused).toHaveBeenCalledExactlyOnceWith('did no work for 120s');
    await pass(10 * IDLE_MS);
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('goes on for as long as it adds a second of CPU within each window', async () => {
    const { party, refused } = watched();
    for (let round = 0; round < 20; round++) {
      await pass(IDLE_MS - 10_000);
      party.ms += 1_000;
    }
    expect(refused).not.toHaveBeenCalled();
  });

  it('does not work by running its timers', async () => {
    const { party, refused } = watched();
    for (let at = 0; at < IDLE_MS; at += 5_000) {
      party.ms += 30;
      await pass(5_000);
    }
    expect(refused).toHaveBeenCalled();
  });

  it('works by writing', async () => {
    const { watch, refused } = watched();
    for (let round = 0; round < 20; round++) {
      await pass(IDLE_MS - 10_000);
      watch.output();
    }
    expect(refused).not.toHaveBeenCalled();
    await pass(IDLE_MS);
    expect(refused).toHaveBeenCalled();
  });

  it('is not charged for time in which nobody could look, as when a laptop slept', async () => {
    const { refused } = watched();
    await pass(IDLE_MS / 2);
    vi.setSystemTime(Date.now() + 3_600_000);
    await pass(IDLE_MS / 2 - 1);
    expect(refused).not.toHaveBeenCalled();
  });

  it('is given ten windows more while it waits for the machine, and then says what it waited for', async () => {
    const { party, refused } = watched();
    party.heldBy = 'pid 7 waited for a disk';
    await pass(11 * IDLE_MS - 1);
    expect(refused).not.toHaveBeenCalled();
    await pass(1);
    expect(refused).toHaveBeenCalledExactlyOnceWith(
      'did no work for 120s, besides 1200s of waiting for the machine (pid 7 waited for a disk)',
    );
  });

  it('is given them again once it has worked', async () => {
    const { party, refused } = watched();
    party.heldBy = 'pid 7 waited for a processor';
    await pass(9 * IDLE_MS);
    party.ms += 1_000;
    await pass(10 * IDLE_MS);
    expect(refused).not.toHaveBeenCalled();
  });

  it('waits for the machine while a reading of it does not come back', async () => {
    const { refused } = watched({ work: () => new Promise(() => {}) });
    await pass(10 * IDLE_MS);
    expect(refused).not.toHaveBeenCalled();
    await pass(IDLE_MS + 5_000);
    expect(refused).toHaveBeenCalledWith(expect.stringContaining('its processes were not listed'));
  });

  it.each([
    ['answers nothing', async () => undefined],
    ['fails', () => Promise.reject(new Error('no such process'))],
  ])('does nothing, as far as anyone can tell, when a reading of it %s', async (_how, work) => {
    const { refused } = watched({ work });
    await pass(IDLE_MS);
    expect(refused).toHaveBeenCalledWith('did no work for 120s');
  });

  it('is ended at its ceiling, counted from when the watch began', async () => {
    const { party, refused } = watched({ ceilingMs: 10_000 });
    party.ms = 50_000;
    await pass(5_000);
    party.ms += 9_000;
    await pass(5_000);
    expect(refused).not.toHaveBeenCalled();
    party.ms += 1_500;
    await pass(5_000);
    expect(refused).toHaveBeenCalledExactlyOnceWith('spent 10.5s of CPU, and 10s is its limit');
  });

  it('counts on when another process takes its place', async () => {
    const { party, refused } = watched({ ceilingMs: 10_000 });
    await pass(5_000);
    party.ms = 9_000;
    await pass(5_000);
    party.ms = 0;
    await pass(5_000);
    party.ms = 2_000;
    await pass(5_000);
    expect(refused).toHaveBeenCalledWith('spent 11s of CPU, and 10s is its limit');
  });

  it('may spend ten times its ceiling under APACK_CEILING=loose, and no more', async () => {
    vi.stubEnv('APACK_CEILING', 'loose');
    const { party, refused } = watched({ ceilingMs: 10_000 });
    await pass(5_000);
    party.ms = 99_000;
    await pass(5_000);
    expect(refused).not.toHaveBeenCalled();
    party.ms = 100_000;
    await pass(5_000);
    expect(refused).toHaveBeenCalledExactlyOnceWith('spent 100s of CPU, and 100s is its limit');
  });

  it('is not told of once the watch was asked to stop, which is done when the reading being taken is', async () => {
    const readings = [Promise.resolve<Work>({ ms: 0 })];
    const { refused, watch } = watched({ work: () => readings.shift()!, ceilingMs: 1_000 });
    await pass(5_000);
    const last = Promise.withResolvers<Work>();
    readings.push(last.promise);
    await pass(5_000);

    const stopped = vi.fn();
    void watch.stop().then(stopped);
    await pass(0);
    expect(stopped, 'the machine is still being asked what runs').not.toHaveBeenCalled();
    last.resolve({ ms: 2_000 });
    await pass(0);
    expect(stopped).toHaveBeenCalled();
    expect(refused).not.toHaveBeenCalled();
  });
});

describe('waiting for another party', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  const idle = async (): Promise<Work> => ({ ms: 0 });

  it('takes its answer however late that is, while it works', async () => {
    let ms = 0;
    const answer = Promise.withResolvers<string>();
    setTimeout(answer.resolve, 50 * IDLE_MS, 'late');
    const waiting = answerWhileWorking(answer.promise, { work: async () => ({ ms: (ms += 1_000) }), what: 'The worker' });
    await pass(50 * IDLE_MS);
    expect(await waiting).toBe('late');
  });

  it('fails naming it once it does nothing', async () => {
    const waiting = expect(answerWhileWorking(new Promise(() => {}), { work: idle, what: 'The worker' })).rejects.toThrow(
      'The worker did not answer, and did no work for 120s',
    );
    await pass(IDLE_MS);
    await waiting;
  });

  it("passes the answer's own failure on", async () => {
    const answer = Promise.reject(new Error('No such file'));
    await expect(answerWhileWorking(answer, { work: idle, what: 'The worker' })).rejects.toThrow('No such file');
  });

  it('asks until there is something, and fails saying what never came', async () => {
    let found: string | undefined;
    const bounds = { work: idle, what: 'No port appeared: the app' };
    const waiting = pollWhileWorking(async () => found, bounds);
    await pass(60_000);
    found = 'here';
    await pass(100);
    expect(await waiting).toBe('here');

    const vain = expect(pollWhileWorking(() => undefined, bounds)).rejects.toThrow('No port appeared: the app did no work for 120s');
    await pass(IDLE_MS + 100);
    await vain;
  });

  it('takes what a question found that was answered after the party was given up on', async () => {
    const slow = Promise.withResolvers<string>();
    const waiting = pollWhileWorking(() => slow.promise, { work: idle, what: 'No port appeared: the app' });
    await pass(2 * IDLE_MS);
    slow.resolve('here');
    expect(await waiting).toBe('here');
  });
});

describe('the processes of a machine', () => {
  const PS = [
    '    1     0     1   0:03.27 Ss   Wed Dec 23 08:00:01 2026    ',
    ' 4242     1  4242  12:01.50 R+   Wed Dec 23 09:00:00 2026    ',
    '  900     1   900 2-03:04:05 D    Sat Dec  5 09:00:00 2026',
    '  901   900   900   01:02:03 Sl   Sat Dec  5 09:00:02 2026',
  ].join('\n');

  it('are read from what ps prints on macOS and on Linux', () => {
    const at = (text: string) => Date.parse(text);
    expect(_parseListing(PS, false)).toEqual([
      { pid: 1, ppid: 0, pgid: 1, cpuMs: 3_270, startedAt: at('Dec 23 2026 08:00:01'), state: 'Ss' },
      { pid: 4242, ppid: 1, pgid: 4242, cpuMs: 721_500, startedAt: at('Dec 23 2026 09:00:00'), state: 'R+' },
      { pid: 900, ppid: 1, pgid: 900, cpuMs: 183_845_000, startedAt: at('Dec 5 2026 09:00:00'), state: 'D' },
      { pid: 901, ppid: 900, pgid: 900, cpuMs: 3_723_000, startedAt: at('Dec 5 2026 09:00:02'), state: 'Sl' },
    ]);
  });

  it('are read from what Windows prints, in units of 100ns', () => {
    expect(_parseListing('4 0 0 0\r\n5120 4 15000000 134112000000000000\r\n', true)).toEqual([
      { pid: 4, ppid: 0, pgid: 4, cpuMs: 0, startedAt: 0, state: '' },
      { pid: 5120, ppid: 4, pgid: 5120, cpuMs: 1_500, startedAt: 13_411_200_000_000, state: '' },
    ]);
  });

  it('are listed, this one among them, with what each is doing', async () => {
    const own = (await _listProcesses())!.find(({ pid }) => pid === process.pid)!;
    expect(own).toMatchObject({ pid: process.pid, ppid: process.ppid });
    expect(own.cpuMs).toBeGreaterThan(0);
    if (process.platform !== 'win32') expect(await _describeProcesses([own])).toMatch(new RegExp(`\\b${process.pid}\\b.*node`));
    expect(await _describeProcesses([])).toBe('');
  });
});

/** A process of a listing: in its parent's group and started after it, unless a case says otherwise */
const listed = (pid: number, ppid: number, more: Partial<ListedProcess> = {}): ListedProcess => ({
  pid,
  ppid,
  pgid: 10,
  cpuMs: 0,
  startedAt: pid * 60_000,
  state: 'S',
  ...more,
});

describe('a process tree', () => {
  it('is its leader, what is in its group, and what any of them started', () => {
    const processes = [
      listed(1, 0, { pgid: 1 }),
      listed(10, 1),
      listed(11, 10),
      listed(12, 11, { pgid: 12 }),
      listed(13, 12, { pgid: 12 }),
      // Its own parent has ended, and its group is the leader's
      listed(14, 1),
      listed(20, 1, { pgid: 20 }),
    ];
    expect(_treeOf(processes, 10).map(({ pid }) => pid)).toEqual([10, 11, 14, 12, 13]);
  });

  it('leaves out one that is older than the process its parent’s id names now', () => {
    const processes = [listed(10, 1, { startedAt: 600_000 }), listed(5, 10, { pgid: 5, startedAt: 300_000 })];
    expect(_treeOf(processes, 10).map(({ pid }) => pid)).toEqual([10]);
  });

  it('keeps counted what a process did before it ended', async () => {
    const listings = [
      [listed(10, 1, { cpuMs: 100 }), listed(11, 10, { cpuMs: 4_000 })],
      [listed(10, 1, { cpuMs: 150 }), listed(12, 10, { cpuMs: 500 })],
      [listed(10, 1, { cpuMs: 150 })],
    ];
    const work = processWork(10, async () => listings.shift());
    expect([(await work())?.ms, (await work())?.ms, (await work())?.ms]).toEqual([4_100, 4_650, 4_650]);
    expect(await work(), 'a machine that lists nothing').toBeUndefined();
  });

  it.each([
    ['D', 0, 'waited for a disk'],
    ['U+', 0, 'waited for a disk'],
    ['R', 0, 'waited for a processor'],
    ['R', 10, undefined],
    ['S', 0, undefined],
  ])('in state %s, having spent %i ms more, %s', async (state, more, wait) => {
    let cpuMs = 70;
    const work = processWork(10, async () => [listed(10, 1), listed(11, 10, { state, cpuMs })]);
    await work();
    cpuMs += more;
    expect((await work())?.heldBy).toBe(wait && `pid 11 ${wait}`);
  });

  it('is nothing to read for one that never started', async () => {
    expect(await processWork(undefined)()).toBeUndefined();
  });

  it('works while a process it started does', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'progress-'));
    const enough = path.join(directory, 'enough');
    const spin = `const fs = require('node:fs'); while (!fs.existsSync(${JSON.stringify(enough)}));`;
    const start = `require('node:child_process').spawnSync(process.execPath, ['-e', ${JSON.stringify(spin)}])`;
    const child = spawn(process.execPath, ['-e', start], { stdio: 'ignore' });
    const ended = once(child, 'exit');
    try {
      const work = processWork(child.pid);
      const first = await settles(async () => {
        const found = await work();
        expect(found?.ms).toBeGreaterThan(0);
        return found!.ms;
      });
      await settles(async () => expect((await work())!.ms).toBeGreaterThan(first + 500));
    } finally {
      fs.writeFileSync(enough, '');
      await ended;
      fs.rmSync(directory, { recursive: true });
    }
  });
});

describe('a program run as promisify(execFile) runs one', () => {
  it('answers what it printed, and fails with what it printed', async () => {
    expect(await execFileWhileWorking(process.execPath, ['-e', 'console.log(1); console.error(2)'])).toEqual({
      stdout: '1\n',
      stderr: '2\n',
    });
    await expect(
      execFileWhileWorking(process.execPath, ['-e', 'console.log(1); console.error(2); process.exitCode = 3']),
    ).rejects.toMatchObject({ code: 3, stdout: '1\n', stderr: '2\n' });
  });

  it('is ended when the signal it was given aborts, and fails with the reason for that', async () => {
    const stopping = new AbortController();
    const run = execFileWhileWorking(process.execPath, ['-e', 'setTimeout(() => {}, 60_000)'], { signal: stopping.signal });
    const reason = new Error('changed my mind');
    stopping.abort(reason);
    await expect(run).rejects.toMatchObject({ name: 'AbortError', cause: reason });
  });

  describe('for as long as it works', () => {
    // Its watch looks every five seconds, which these cases make pass at once. What the program does takes its own time
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    const lookUntil = (done: () => boolean) =>
      settles(() => {
        vi.advanceTimersByTime(5_000);
        expect(done()).toBe(true);
      });

    it.skipIf(process.platform === 'win32')('is left alone past its `timeout` on the clock, which is the CPU it may spend', async () => {
      let printed: string | undefined;
      const run = execFileWhileWorking('/bin/sh', ['-c', 'sleep 1; echo done'], { timeout: 500 }).then(({ stdout }) => (printed = stdout));
      // It looks at it a few times only: twenty four looks that find nothing are the idle window
      for (let looks = 0; looks < 5; looks++) await vi.advanceTimersByTimeAsync(5_000);
      await run;
      expect(printed).toBe('done\n');
    });

    it('is ended once it has spent that, saying so', async () => {
      let failure: Error | undefined;
      void execFileWhileWorking(process.execPath, ['-e', 'for (;;);'], { timeout: 200 }).catch((error: Error) => (failure = error));
      await lookUntil(() => failure !== undefined);
      expect(failure!.message).toMatch(/for \(;;\); was ended: it spent [\d.]+s of CPU, and 0\.2s is its limit/);
    });
  });
});
