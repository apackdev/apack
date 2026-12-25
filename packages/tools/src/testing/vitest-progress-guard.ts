// A vitest setup file: a test fails once nothing happens in it any more, and never because the clock ran.
//
// A busy machine makes a test slow and never stuck, so a deadline on the clock fails healthy tests for the load they
// ran under. This watches the worker's process tree instead, the worker and everything it started, as every process is
// watched here (`@apackdev/sdk/progress`). A test fails when that tree has done nothing for `IDLE_MS`, or has spent
// `CPU_MS`, or what the test declares (`meta: cpuBudget(ms)`), which only a loop that spins does. A file's hooks and
// the time between its tests are watched in the same way.
//
// What it can't see is a worker blocked in synchronous code, whose timers don't run: vitest fails that one, when it
// gets no answer for a minute.
//
// A file also fails when a process it started runs on out of its worker's reach (`leftover-processes.ts`).
import { aroundAll, aroundEach, expect, inject, vi } from 'vitest';
import {
  _describeProcesses,
  _listProcesses,
  _treeOf,
  IDLE_MS,
  processWork,
  watchWork,
  type Watch,
  type WatchOptions,
} from '@apackdev/sdk/progress';
import { leftBehind } from './leftover-processes.ts';
// What a config provides and a test declares are typed with the package's vitest entry, which packs import
import type { ProgressMeta } from './vitest.ts';

/** The real timers, taken as this loads: a test that fakes them replaces the globals, and may leave it at that */
const { setTimeout, setInterval, clearInterval, setImmediate } = globalThis;
const timers = { setTimeout, setInterval, clearInterval };

/** What one test may spend unless it declares more: far past what any here needs, since all it does is end a loop */
const CPU_MS = 300_000;

/** How many tests of one file vitest runs at once, where they are concurrent. What their worker spends is theirs together */
const AT_ONCE = 5;

const idleMs = inject('apack.idleMs') ?? IDLE_MS;

// A poll can't do without a clock, and what one waits for is mostly work of this process and of what it starts, which a
// busy machine makes late. So its default is the window above and not the one second vitest gives it. It costs a poll
// that succeeds nothing, and a call that names a timeout of its own keeps that. `vi.waitFor` has no default to set
vi.setConfig({ expect: { poll: { timeout: idleMs } } });
const { waitFor } = vi;
vi.waitFor = (callback, options = {}) => waitFor(callback, typeof options === 'number' ? options : { timeout: idleMs, ...options });

/** What this worker was waiting for, as far as anything here can say: a disk, an event that never came and a child that hung all look alike from outside */
async function whatItWaitedFor(): Promise<string> {
  // Each wait of `settles` (`@apackdev/sdk/testing`) says what it waits for, in the words of its test
  const waits = (globalThis as { [key: symbol]: Set<() => string> | undefined })[Symbol.for('apack.waits')] ?? new Set();
  const tree = _treeOf((await _listProcesses()) ?? [], process.pid);
  return [
    waits.size > 0 ? [...waits].map((wait) => `It waited for: ${wait()}`).join('\n') : 'No wait of its own (`settles`) was unmet.',
    `Its event loop held: ${[...new Set(process.getActiveResourcesInfo())].join(', ') || 'nothing'}`,
    `Its processes:\n${await _describeProcesses(tree)}`,
  ].join('\n');
}

/** A watch over this worker, and what fails when it gives up */
function bound(what: string, options: WatchOptions): { refused: Promise<never>; watch: Watch } {
  const { promise: refused, reject } = Promise.withResolvers<never>();
  const onRefused = async (why: string) =>
    reject(new Error(`${what} ${why}. A test that is only slow is never failed for it.\n${await whatItWaitedFor()}`));
  return {
    refused,
    watch: watchWork({ idleMs, timers, onRefused: (why) => void onRefused(why), ...options }),
  };
}

/** The watches of this file that ended. One may still be listing processes, with a process of this worker's */
const ended: Promise<void>[] = [];
let testsRunning = 0;

aroundAll(async (runSuite) => {
  const file = expect.getState().testPath ?? 'This file';
  const work = processWork(process.pid);
  const { refused, watch } = bound(`${file}, in its hooks or between its tests,`, {
    // While a test runs it is the test that is judged
    work: async () => {
      if (testsRunning === 0) return work();
      watch.output();
      return undefined;
    },
  });
  const run = async () => {
    await runSuite();
    const left = await leftBehind(timers);
    if (left) {
      throw new Error(
        `${file} left this running:\n${left}A process a spec starts is gone when its file ends: stop it and wait for it to exit, or `
          + 'have it end by itself once its fixture is deleted. One that lost its parent can be that of a file that ran beside this one: '
          + 'run alone, only the file that started it fails.',
      );
    }
  };
  try {
    await Promise.race([run(), refused]);
  } finally {
    // Waited for here, or that process outlives the worker, and the file after this one is failed for it
    await Promise.all([...ended, watch.stop()]);
  }
});

aroundEach(async (runTest, { task }) => {
  const { cpuBudgetMs = CPU_MS } = task.meta as ProgressMeta;
  const { refused, watch } = bound(`"${task.name}"`, {
    work: processWork(process.pid),
    ceilingMs: cpuBudgetMs * (task.concurrent ? AT_ONCE : 1),
  });
  testsRunning++;
  try {
    await Promise.race([runTest(), refused]);
    // The worker answers vitest between turns of its event loop, which a synchronous test never turns: a file of such
    // tests would be one block as long as all of them, and past the minute vitest waits for an answer
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  } finally {
    testsRunning--;
    ended.push(watch.stop());
  }
});
