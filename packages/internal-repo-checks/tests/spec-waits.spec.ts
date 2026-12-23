// A spec may wait for something to have happened. It may not assert how long that takes: a sleep puts a guess about
// duration into every passing run, and when the guess is short the failure reads like the bug the spec looks for. A wait
// is driven by what it waits for, and names what never happened (`settles`, `@apackdev/sdk/testing`), and what bounds a
// test is the progress guard every configuration loads.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { WORKSPACES } from '../../../scripts/lib/steps.ts';
import {
  bareWaitKey,
  bareWaits,
  clockedDeadlines,
  clockedTests,
  specFilesUnder,
  type BareWait,
  type Clock,
} from '../../../scripts/lib/test-timeouts.ts';
import { tsFilesUnder } from '../../../scripts/lib/process-spawns.ts';

/**
 * Waits whose subject genuinely is elapsed time, and why each one is.
 *
 * An entry is a claim that nothing observable would do — that the test is about a duration passing, or about
 * something *not* happening for a while. Four shapes qualify and no fifth has turned up: a delay inside a
 * handler, which is the production shape under test rather than the test waiting; a cycle that has to be
 * allowed to pass; a poll of something with no event to offer; and a race whose timer *is* the answer.
 */
const BARE_WAIT_BY_DESIGN: Record<string, string> = {
  // Examined: both of this file's sleeps prove a *negative* — that a schedule stopped with its app does not tick
  // into the next test — and a negative cannot be polled for, there being no condition to await. The elapsed time
  // is the subject, which its header says too. Its one clocked wait was on a positive condition and is now a poll
  'packages/default-setup/tests/harness-app-stop.spec.ts > wait':
    'the wait is the assertion: it proves a stopped schedule does not tick, so shortening it removes the check',
  'packages/apack-host/tests/broker/lifetime.spec.ts > keeps a session when its client leaves and an owner holds the broker':
    'the subject is a session that must *not* end, and attach is absent from the broker client, so a second '
    + 'client cannot ask about a session it did not open and there is no event that says "still here". Load '
    + 'can only make this pass falsely, never fail falsely',
  'packages/apack-host/tests/broker/lifetime.spec.ts > reaped':
    'the case it serves closes the only client, so no connection remains for an event to arrive on and the '
    + "OS is the only witness left. Its sibling, where a client is still connected, awaits the broker's own "
    + '`onExit` instead',
  'packages/apack-host/tests/bus/reply.spec.ts > after':
    "a delay inside the handler under test — a backend system's work is I/O, so it awaits before it answers, "
    + 'which is what makes the delivery scope load-bearing. The cases await the answer',
  'packages/apack-host/tests/bus/delivery-is-synchronous.spec.ts > onATimer':
    'the timer *is* the subject: what the case asserts is that a send made from one carries no sender, '
    + 'because the delivery it was scheduled in has ended. Awaiting an event instead would remove the only '
    + 'thing being tested',
  'packages/apack-host/tests/database/write-lock.spec.ts > waitFor':
    'polls a file lock, which has no event to subscribe to, and already deadlines naming what it waited for — '
    + 'the poll half of the rule, done properly',
};

const testTrees = [...WORKSPACES.keys()].map((dir) => path.join(REPO_ROOT, 'packages', dir, 'tests'));

/** Every spec file of the workspaces */
const specs = (): string[] => testTrees.flatMap(specFilesUnder);

/** Every bare wait in them */
const waits = (): BareWait[] => specs().flatMap((file) => bareWaits(file, REPO_ROOT));

const accounted = new Set(Object.keys(BARE_WAIT_BY_DESIGN));

describe('a spec waits for the thing it waits for', () => {
  // The population, not a spot check: a check that walked no files reports nothing and looks the same as a pass
  it('reads every spec', () => {
    population('spec files', specs(), { atLeast: 300 });
  });

  it('has no bare wait that nothing accounts for', () => {
    const unaccounted = waits()
      .filter((wait) => !accounted.has(bareWaitKey(wait)))
      .map((wait) => `${wait.file}:${wait.line} > ${wait.name}`);

    expect(
      unaccounted,
      [
        'A spec may not sleep and then assert. Await the thing instead — `settles` from @apackdev/sdk/testing',
        'for a condition to poll (the one a pack can reach too), or `_whenSatisfied`/`_byDeadline` from',
        '@apackdev/sdk/testing/waiting for an event. If the elapsed time really is the subject, add it to',
        'BARE_WAIT_BY_DESIGN with the reason.',
      ].join(' '),
    ).toEqual([]);
  });

  // A list is honest only while each entry is still real; a converted wait should leave its row behind
  it('lists nothing whose wait has gone', () => {
    const live = new Set(waits().map(bareWaitKey));
    expect(
      [...accounted].filter((key) => !live.has(key)),
      'drop these: the wait they name is no longer there',
    ).toEqual([]);
  });
});

/**
 * Test files that hold a clocked deadline on purpose, with why.
 *
 * A wait on another process has no deadline of its own: the vitest progress guard bounds the whole test by its
 * progress, and a clock inside it fails healthy work on a busy machine. What qualifies is a wait on this process's
 * own state, where nothing outside it is slowed by load and a quick failure beats the guard's stall window.
 */
const CLOCK_BY_DESIGN: Record<string, string> = {};

/**
 * Every test file the clocks are counted over: vitest's, and only those. The remedy is to drop the timeout, because the
 * progress guard bounds the test, and that guard runs under vitest. Playwright gives a test and a wait nothing but a clock
 */
const testFiles = (): string[] =>
  testTrees.flatMap((dir) => tsFilesUnder(dir)).filter((file) => !/\/(node_modules|dist|\.apack)\//.test(file));

const clocksByFile = (): Map<string, Clock[]> => {
  const byFile = new Map<string, Clock[]>();
  for (const file of testFiles()) {
    const found = clockedDeadlines(file, REPO_ROOT);
    if (found.length > 0) byFile.set(found[0]!.file, found);
  }
  return byFile;
};

describe('a test is bounded by its progress, not a clock', () => {
  it('reads a clock where it is one, and not where the same word is data, a handle or a switch', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clocked-deadlines-'));
    try {
      const file = path.join(dir, 'case.spec.ts');
      fs.writeFileSync(
        file,
        [
          "import { execFile, spawnSync } from 'node:child_process';",
          "import { promisify } from 'node:util';",
          "import { execFileWhileWorking } from '@apackdev/sdk/progress';",
          'const run = promisify(execFile);',
          // clocks
          'await vi.waitFor(check, { timeout: 20_000 });',
          'await expect.poll(read, 5_000);',
          "spawnSync('git', [], { timeout: 1_000 });",
          "await run('ps', [], { timeout: 2_000 });",
          'AbortSignal.timeout(500);',
          'test.setTimeout(180_000);',
          'await page.waitForTimeout(300);',
          "await expect(page.locator('x')).toBeVisible({ timeout: 10_000 });",
          // not clocks: CPU, a switch, data, a handle, and the runner's own (another check's subject)
          "await execFileWhileWorking('ps', [], { timeout: 5_000 });",
          'await vi.waitFor(check, { timeout: 0 });',
          'expect(options).toEqual({ timeout: 5_000 });',
          'pending.set(id, { timeout: setTimeout(fail, 5_000) });',
          "it.skip('slow', { timeout: 9_000 }, () => {});",
        ].join('\n'),
      );
      expect(clockedDeadlines(file, dir).map((clock) => clock.what)).toEqual([
        'vi.waitFor',
        'expect.poll',
        'spawnSync',
        'run',
        'AbortSignal.timeout',
        'test.setTimeout',
        'page.waitForTimeout',
        'toBeVisible',
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads the test trees', () => {
    population('test files', testFiles(), { atLeast: 600 });
  });

  it('has no clocked deadline that neither list accounts for', () => {
    const unaccounted = [...clocksByFile()]
      .filter(([file]) => CLOCK_BY_DESIGN[file] === undefined)
      .flatMap(([, clocks]) => clocks.map((clock) => `${clock.file}:${clock.line}: ${clock.what}`));
    expect(
      unaccounted,
      [
        'A wait on another process takes no deadline: the progress guard bounds the test. Drop the timeout, or bound a',
        "child process with execFileWhileWorking. A wait on this process's own state may keep one, in CLOCK_BY_DESIGN.",
      ].join(' '),
    ).toEqual([]);
  });

  it('lists nothing by design that no longer holds a clock', () => {
    const byFile = clocksByFile();
    expect(Object.keys(CLOCK_BY_DESIGN).filter((file) => !byFile.has(file))).toEqual([]);
  });

  it('gives no test or hook a timeout, which vitest measures on the clock', () => {
    const found = specs().flatMap((file) => clockedTests(file).map((line) => `${path.relative(REPO_ROOT, file)}:${line}`));
    expect(found, 'drop it: the progress guard ends a test that stalls. One that works for long declares cpuBudget(ms)').toEqual([]);
  });

  it('reads a timeout in any place a test or a hook takes one, and a CPU budget as none', () => {
    using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'clocked-tests-'));
    const file = path.join(temporary.path, 'case.spec.ts');
    const lines = [
      "it('trailing', () => {}, 5_000);",
      "it.each([1])('each', async () => {}, 60_000);",
      "it('options', { timeout: 9_000 }, () => {});",
      'beforeAll(async () => {}, 240_000);',
      // None: CPU, an option that is no clock, a body that sets a timer
      "it('budget', { meta: cpuBudget(60_000) }, () => {});",
      "it('retried', { retry: 1 }, () => {});",
      "it('timer', () => { setTimeout(() => {}, 500); });",
    ];
    fs.writeFileSync(file, lines.join('\n'));
    expect(clockedTests(file)).toEqual([1, 2, 3, 4]);
  });
});
