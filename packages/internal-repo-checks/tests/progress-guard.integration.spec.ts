// The progress guard (`@apackdev/testing`'s `vitest-progress-guard.ts`) over a real vitest run: what it fails and
// what it leaves alone, read from vitest's own JSON report. The configuration of every suite here (`hostSuite`) turns
// vitest's clock off and loads it, so this is the whole of what bounds a test.
//
// Each fixture file acts out one shape. The idle window is the config's (`apack.idleMs`), shortened for these specs
// alone, and no shorter: a test works once it adds a second of CPU within a window, and on a busy machine it has a
// fraction of a core.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { runWatched } from '../../../scripts/lib/watched-spawn.ts';

const IDLE_MS = 15_000;
// By the process's CPU and never by the clock: on a busy machine a stretch of clock buys a fraction of the CPU, and a test
// meant to spend past a budget, or to keep its tree working, would then pass without having done either
const burn = (ms: number) =>
  `{ const from = process.cpuUsage(); for (;;) { const { user, system } = process.cpuUsage(from); if (user + system >= ${ms * 1000}) break; } }`;

const FIXTURES: Record<string, string> = {
  'awaits.spec.ts': `import { it } from 'vitest';
    it('awaits forever', async () => { await new Promise(() => {}); });
    it('runs after the stalled one', () => {});`,
  // Fake timers replace the clock the guard would read, so this hang is found only by a guard holding the real one
  'faked.spec.ts': `import { it, vi } from 'vitest';
    it('fakes timers and awaits forever', async () => { vi.useFakeTimers(); await new Promise(() => {}); });`,
  'hook.spec.ts': `import { beforeAll, it } from 'vitest';
    beforeAll(async () => { await new Promise(() => {}); });
    it('never reached', () => {});`,
  // The child reads what the worker never writes, and so ends with it
  'child.spec.ts': `import { it } from 'vitest';
    import { spawn } from 'node:child_process';
    it('waits on a child that sleeps', async () => {
      const child = spawn(process.execPath, ['-e', 'process.stdin.resume()']);
      await new Promise((resolve) => child.on('exit', resolve));
    });`,
  // A wait with no clock of its own, for something that never happens: what the test says it is waiting for is
  // the one sentence a stall would otherwise leave out
  'unmet.spec.ts': `import { expect, it } from 'vitest';
    import { settles } from ${JSON.stringify(path.join(REPO_ROOT, 'packages/apack-sdk/src/testing/waiting.ts'))};
    it('waits for what never happens', async () => { await settles(() => expect(0, 'the watcher started no rebuild').toBe(1)); });`,
  // Works without once yielding for longer than the idle window: the guard's timer cannot run until it is done
  'blocks.spec.ts': `import { it } from 'vitest';
    it('works synchronously for longer than the idle window', async () => {
      ${burn(IDLE_MS + 5_000)}
      // And goes on working after, in turns: the reading the guard was kept from taking is taken while it still runs
      for (let i = 0; i < 8; i++) { ${burn(300)} await new Promise((r) => setTimeout(r, 300)); }
    });`,
  // Longer on the clock than vitest's own 5s default, working throughout: what a busy machine does to a test
  'slow.spec.ts': `import { it } from 'vitest';
    it('is slow and working', async () => {
      for (let i = 0; i < 12; i++) { ${burn(500)} await new Promise((r) => setTimeout(r, 500)); }
    });`,
  'spin.spec.ts': `import { it } from 'vitest';
    it('spins', { meta: { cpuBudgetMs: 2_000 } }, async () => {
      for (;;) { ${burn(200)} await new Promise((r) => setImmediate(r)); }
    });`,
  // Two tests running together, each inside its own budget and past it together. What each spent can't be told apart
  'concurrent.spec.ts': `import { describe, it } from 'vitest';
    const share = async () => { for (let i = 0; i < 40; i++) { ${burn(100)} await new Promise((r) => setImmediate(r)); } };
    describe.concurrent('together', () => {
      it('one', { meta: { cpuBudgetMs: 5_000 } }, share);
      it('two', { meta: { cpuBudgetMs: 5_000 } }, share);
    });`,
  // Past its budget, and then done
  'over.spec.ts': `import { it } from 'vitest';
    it('spends past its budget', { meta: { cpuBudgetMs: 1_000 } }, () => { ${burn(3_000)} });`,
  // Started to outlive its starter, and nothing ends it. Each of these sleeps ends by itself, so none outlives
  // this spec by more than its seconds
  'detaches.spec.ts': `import { it } from 'vitest';
    import { spawn } from 'node:child_process';
    it('detaches a process and ends', () => { spawn('sleep', ['20'], { detached: true, stdio: 'ignore' }).unref(); });`,
  // What a git hook left in the background is: its parent exits and it runs on in the worker's process group. The timers
  // stay faked, and how long the guard looks at that process is still a matter of the real ones
  'orphans.spec.ts': `import { it, vi } from 'vitest';
    import { spawn } from 'node:child_process';
    it('starts a process whose parent exits', async () => {
      const shell = spawn('sh', ['-c', 'sleep 21 &'], { stdio: 'ignore' });
      await new Promise((resolve) => shell.on('exit', resolve));
      vi.useFakeTimers();
    });`,
  // One signalled and not waited for, and one that ends by itself moments after its file does
  'ends.spec.ts': `import { it } from 'vitest';
    import { spawn } from 'node:child_process';
    it('signals a detached process without waiting for it', () => { spawn('sleep', ['22'], { detached: true, stdio: 'ignore' }).kill(); });
    it('detaches a process that is about to end', () => { spawn('sleep', ['1'], { detached: true, stdio: 'ignore' }).unref(); });`,
};

interface Report {
  testResults: { name: string; message: string; assertionResults: { title: string; status: string; failureMessages: string[] }[] }[];
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'progress-guard-'));
afterAll(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

async function runFixtures(name: string, include: readonly string[], env: NodeJS.ProcessEnv = {}): Promise<Report> {
  const root = path.join(temp, name);
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules', 'vitest'), path.join(root, 'node_modules', 'vitest'), 'dir');
  for (const file of include) fs.writeFileSync(path.join(root, file), FIXTURES[file]!);
  fs.writeFileSync(
    path.join(root, 'vitest.config.ts'),
    `import { hostSuite } from ${JSON.stringify(path.join(REPO_ROOT, 'scripts/lib/host-suite.ts'))};
    export default hostSuite(import.meta.filename, {
      test: { include: ${JSON.stringify(include)}, provide: { 'apack.idleMs': ${IDLE_MS} } },
    });`,
  );
  const out = path.join(root, 'report.json');
  let output = '';
  await runWatched(
    [
      process.execPath,
      path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'),
      'run',
      '--config',
      path.join(root, 'vitest.config.ts'),
      '--reporter=json',
      `--outputFile=${out}`,
      `--maxWorkers=${include.length}`,
    ],
    { cwd: root, env: { ...process.env, ...env }, output: (text) => (output += text.toString()) },
  );
  expect(fs.existsSync(out), `vitest wrote no report:\n${output}`).toBe(true);
  return JSON.parse(fs.readFileSync(out, 'utf-8')) as Report;
}

const outcome = (report: Report, file: string, test: string) =>
  report.testResults.find((result) => result.name.endsWith(file))?.assertionResults.find((each) => each.title === test);

const saidOf = (report: Report, file: string, test: string) => outcome(report, file, test)!.failureMessages.join('\n');
const STALLED = `did no work for ${IDLE_MS / 1000}s`;

describe('a test', () => {
  let report: Report;
  beforeAll(async () => {
    report = await runFixtures('bounds', [
      'awaits.spec.ts',
      'faked.spec.ts',
      'hook.spec.ts',
      'child.spec.ts',
      'unmet.spec.ts',
      'slow.spec.ts',
      'spin.spec.ts',
      'concurrent.spec.ts',
      'blocks.spec.ts',
    ]);
  });

  it('that awaits forever fails, as itself, and the next one runs', () => {
    expect(outcome(report, 'awaits.spec.ts', 'awaits forever')).toMatchObject({ status: 'failed' });
    expect(saidOf(report, 'awaits.spec.ts', 'awaits forever')).toContain(`"awaits forever" ${STALLED}`);
    expect(outcome(report, 'awaits.spec.ts', 'runs after the stalled one')).toMatchObject({ status: 'passed' });
  });

  it('that hangs with its timers faked fails too', () => {
    expect(saidOf(report, 'faked.spec.ts', 'fakes timers and awaits forever')).toContain(STALLED);
  });

  it('whose hook awaits forever fails with its file, which is named', () => {
    const file = report.testResults.find((result) => result.name.endsWith('hook.spec.ts'))!;
    expect(file.message).toMatch(new RegExp(`hook\\.spec\\.ts, in its hooks or between its tests, ${STALLED}`));
  });

  // Unix alone: Windows has no listing that says what state a process is in
  it.skipIf(process.platform === 'win32')('that waits on a child that sleeps fails, saying what that one was doing', () => {
    const said = saidOf(report, 'child.spec.ts', 'waits on a child that sleeps');
    expect(said).toContain(STALLED);
    // Asleep, or ready to run on a busy machine, with the command it was started as
    expect(said).toMatch(/^ +\d+ +\d+ +[SR]\S* .*process\.stdin/m);
  });

  it('that waits for what never happens fails, saying so in its own words', () => {
    expect(saidOf(report, 'unmet.spec.ts', 'waits for what never happens')).toMatch(
      /It waited for: the watcher started no rebuild.* \(asked \d+ times\)/,
    );
  });

  it('that works the whole time is left alone, when it never lets the guard look and when it is slow on the clock', () => {
    expect(outcome(report, 'blocks.spec.ts', 'works synchronously for longer than the idle window')).toMatchObject({ status: 'passed' });
    expect(outcome(report, 'slow.spec.ts', 'is slow and working')).toMatchObject({ status: 'passed' });
  });

  it('that runs beside others is not charged for what they spend', () => {
    expect(outcome(report, 'concurrent.spec.ts', 'one')).toMatchObject({ status: 'passed' });
    expect(outcome(report, 'concurrent.spec.ts', 'two')).toMatchObject({ status: 'passed' });
  });

  it('that spins fails at the CPU it may spend', () => {
    expect(saidOf(report, 'spin.spec.ts', 'spins')).toMatch(/"spins" spent [\d.]+s of CPU, and 2s is its limit/);
  });

  it('may spend past its budget under APACK_CEILING=loose, and still fails once it does nothing', async () => {
    const loose = await runFixtures('ceiling-loose', ['over.spec.ts', 'awaits.spec.ts'], { APACK_CEILING: 'loose' });
    expect(outcome(loose, 'over.spec.ts', 'spends past its budget')).toMatchObject({ status: 'passed' });
    expect(outcome(loose, 'awaits.spec.ts', 'awaits forever')).toMatchObject({ status: 'failed' });
  });
});

// Unix alone: a listing there says which process group each process is in, which is what both shapes are read from
describe.skipIf(process.platform === 'win32')('a file that ends with a process still running', () => {
  const file = (report: Report, name: string) => report.testResults.find((result) => result.name.endsWith(name))!;

  it('fails a file that detached a process, naming it, and leaves alone one whose processes are on their way out', async () => {
    const report = await runFixtures('detached', ['detaches.spec.ts', 'ends.spec.ts']);

    expect(outcome(report, 'detaches.spec.ts', 'detaches a process and ends'), 'its tests passed').toMatchObject({ status: 'passed' });
    expect(file(report, 'detaches.spec.ts').message).toMatch(/detaches\.spec\.ts left this running:\n[^]*sleep 20/);
    expect(file(report, 'ends.spec.ts')).toMatchObject({ status: 'passed', message: '' });
  });

  // Alone in its run: nothing is left to say which worker an orphan came from, so a file running beside this one
  // would be failed for it too
  it('fails a file whose process lost its parent and ran on', async () => {
    const report = await runFixtures('orphaned', ['orphans.spec.ts']);

    expect(file(report, 'orphans.spec.ts').message).toMatch(/orphans\.spec\.ts left this running:\n[^]*sleep 21/);
  });
});
