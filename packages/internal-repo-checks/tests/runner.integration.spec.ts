// What a run does, over small repositories of its own: which steps ran is read from a file each step adds a line to.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { Runner, type Result, type Step } from '../../../scripts/lib/runner.ts';

const made: string[] = [];
afterEach(() => made.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

function temporary(name: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));
  made.push(dir);
  return dir;
}

const git = (root: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=spec', '-c', 'user.email=spec@example.com', ...args], { cwd: root });

/** A repository holding `files`, committed */
async function repository(files: Record<string, string>): Promise<string> {
  const root = temporary('runner');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  await git(root, 'init', '--quiet');
  await git(root, 'add', '--all');
  await git(root, 'commit', '--quiet', '--message', 'files');
  return root;
}

/** Runs `steps` in `root`, and answers how each ended. `passes` is what worktrees share, and `here` what each has of its own */
async function run(
  root: string,
  steps: Step[],
  {
    cores = 4,
    passes = path.join(root, '.git/passes'),
    here = path.join(root, '.git/here'),
    keepGoing = false,
    environment = '',
    checkEnvironment = '',
  } = {},
): Promise<Record<string, Result['state']>> {
  const runner = new Runner(steps, { root, passes, here, environment, checkEnvironment });
  const results = await runner.run(steps, { cores: () => cores, keepGoing, logs: path.join(here, 'logs'), onEnd: () => {} });
  return Object.fromEntries(results.map(({ step, state }) => [step.name, state]));
}

const check: Step = { name: 'check', run: 'grep -q good src/a.txt', inputs: ['src'] };

it('takes a check as passed until something it reads changes, and only then runs it again', async () => {
  const root = await repository({ 'src/a.txt': 'good', 'src/b.txt': 'more', 'other.txt': 'one' });
  expect(await run(root, [check])).toEqual({ check: 'passed' });
  expect(await run(root, [check])).toEqual({ check: 'cached' });

  fs.writeFileSync(path.join(root, 'other.txt'), 'two');
  expect(await run(root, [check]), 'it does not read that file').toEqual({ check: 'cached' });

  fs.writeFileSync(path.join(root, 'src/new.txt'), 'not in git yet');
  expect(await run(root, [check]), 'an untracked file is read like any other').toEqual({ check: 'passed' });

  fs.rmSync(path.join(root, 'src/new.txt'));
  expect(await run(root, [check]), 'the content it passed on before').toEqual({ check: 'cached' });

  fs.rmSync(path.join(root, 'src/b.txt'));
  expect(await run(root, [check]), 'one that is gone and still in the index is not there to read').toEqual({ check: 'passed' });
});

it('runs a check again when its command changes, or where or with what it runs', async () => {
  const root = await repository({ 'src/a.txt': 'good', 'src/src/a.txt': 'bad' });
  expect(await run(root, [check])).toEqual({ check: 'passed' });
  expect(await run(root, [{ ...check, run: 'grep -q better src/a.txt' }])).toEqual({ check: 'failed' });
  expect(await run(root, [{ ...check, cwd: 'src' }])).toEqual({ check: 'failed' });
  expect(await run(root, [{ ...check, env: { STRICT: '1' } }]), 'a variable of its own').toEqual({ check: 'passed' });
  expect(await run(root, [check], { environment: 'STRICT=1' }), 'one of the run').toEqual({ check: 'passed' });
  expect(await run(root, [check])).toEqual({ check: 'cached' });
});

it('keeps nothing of a failure', async () => {
  const root = await repository({ 'src/a.txt': 'bad' });
  expect(await run(root, [check])).toEqual({ check: 'failed' });
  expect(await run(root, [check])).toEqual({ check: 'failed' });
});

it('keeps what the tests of a failed step left beside its output, and not what an earlier run left', async () => {
  const root = await repository({ 'src/a.txt': 'good' });
  const leave = 'rm -rf results; mkdir results; echo trace > results/trace.txt';
  const tests = (command: string) => run(root, [{ name: 'tests', run: command, inputs: ['src'], leaves: ['results', 'missing'] }]);
  const logs = path.join(root, '.git/here/logs');

  await tests(leave);
  expect(fs.readdirSync(logs), 'it passed').toEqual(['tests.log']);
  await tests('exit 1');
  expect(fs.readdirSync(logs), 'the passed run left them').toEqual(['tests.log']);
  await tests(`${leave}; exit 1`);
  expect(fs.readFileSync(path.join(logs, 'tests/results/trace.txt'), 'utf8')).toBe('trace\n');
  expect(fs.readFileSync(path.join(logs, 'tests.log'), 'utf8')).toContain('Kept: .git/here/logs/tests/results\n');
});

it('does not count a pass over a file that changed meanwhile, for the old content nor the new', async () => {
  const root = await repository({ 'src/a.txt': 'one' });
  const edited: Step = { name: 'check', run: 'printf two > src/a.txt', inputs: ['src'] };
  expect(await run(root, [edited])).toEqual({ check: 'changed while it ran' });
  expect(await run(root, [edited]), 'nothing was kept for the new content').toEqual({ check: 'passed' });

  fs.writeFileSync(path.join(root, 'src/a.txt'), 'one');
  expect(await run(root, [edited]), 'nor for the old').toEqual({ check: 'changed while it ran' });
});

const build: Step = {
  name: 'build',
  // What it writes is the source without its comments
  run: 'mkdir -p dist && grep -v "^#" src/a.txt > dist/a.txt',
  inputs: ['src'],
  outputs: ['dist'],
};
const reader: Step = { name: 'reader', run: 'grep -q good dist/a.txt', inputs: ['dist'] };
const built = { 'src/a.txt': 'good\n', '.gitignore': 'dist\n' };

it('runs what reads a build after it, and not again when the next build wrote the same', async () => {
  const root = await repository(built);
  expect(await run(root, [reader, build])).toEqual({ build: 'passed', reader: 'passed' });

  fs.writeFileSync(path.join(root, 'src/a.txt'), '# a comment\ngood\n');
  expect(await run(root, [reader, build])).toEqual({ build: 'passed', reader: 'cached' });

  fs.writeFileSync(path.join(root, 'src/a.txt'), 'good, and more\n');
  expect(await run(root, [reader, build])).toEqual({ build: 'passed', reader: 'passed' });
});

it('runs a check again with what only a check depends on, and builds nothing again for it', async () => {
  const root = await repository(built);
  await run(root, [reader, build], { checkEnvironment: 'one broker' });
  expect(await run(root, [reader, build], { checkEnvironment: 'another' })).toEqual({ build: 'cached', reader: 'passed' });
  expect(await run(root, [reader, build], { environment: 'STRICT=1', checkEnvironment: 'another' }), 'what decides both').toEqual({
    build: 'passed',
    reader: 'passed',
  });
});

it('builds again when what it built is gone or was written to', async () => {
  const root = await repository(built);
  await run(root, [build]);
  expect(await run(root, [build])).toEqual({ build: 'cached' });

  fs.writeFileSync(path.join(root, 'dist/a.txt'), 'edited');
  expect(await run(root, [build])).toEqual({ build: 'passed' });

  fs.rmSync(path.join(root, 'dist'), { recursive: true });
  expect(await run(root, [build])).toEqual({ build: 'passed' });
});

it('names the build that a check reads and that is older than its source', async () => {
  const root = await repository({ ...built, 'other.txt': 'one' });
  const reads = { ...reader, inputs: ['dist', 'other.txt'] };
  await run(root, [build, reads]);
  const older = () => {
    const runner = new Runner([build, reads], { root, passes: path.join(root, '.git/passes'), here: path.join(root, '.git/here') });
    return runner.staleNeedsOf([reads]).map(({ step, why }) => `${step.name}: ${why}`);
  };
  fs.writeFileSync(path.join(root, 'other.txt'), 'two');
  expect(older(), 'the check reads that, and no build does').toEqual([]);

  fs.writeFileSync(path.join(root, 'src/a.txt'), 'better');
  expect(older()).toEqual(['build: src/a.txt changed']);
});

it('shares a check between worktrees, and builds in each', async () => {
  const root = await repository(built);
  const passes = temporary('passes');
  await run(root, [build, reader], { passes });

  const other = path.join(temporary('worktree'), 'other');
  await git(root, 'worktree', 'add', '--quiet', '--detach', other);
  expect(await run(other, [build, reader], { passes, here: temporary('here') })).toEqual({ build: 'passed', reader: 'cached' });
});

it('starts nothing after a failure, and waits for what runs', async () => {
  const root = await repository({ 'src/a.txt': 'bad' });
  const slow: Step = { name: 'slow', run: 'sleep 1; echo done > .git/slow', inputs: ['src'] };
  const later: Step = { name: 'later', run: 'echo done > .git/later', inputs: ['src'], after: ['slow'] };
  expect(await run(root, [check, slow, later])).toEqual({ check: 'failed', slow: 'passed' });
  expect(fs.existsSync(path.join(root, '.git/slow'))).toBe(true);
  expect(fs.existsSync(path.join(root, '.git/later'))).toBe(false);
});

it('goes on after a failure where asked to, with what does not need the step that failed', async () => {
  const root = await repository({ ...built, 'src/b.txt': 'good' });
  const broken: Step = { ...build, run: 'exit 1' };
  const other: Step = { name: 'other', run: 'grep -q good src/b.txt', inputs: ['src/b.txt'], after: ['check'] };
  expect(await run(root, [broken, reader, check, other], { cores: 1, keepGoing: true })).toEqual({
    build: 'failed',
    check: 'passed',
    other: 'passed',
  });
});

it('keeps no more cores busy than there are', async () => {
  const root = await repository({ 'src/a.txt': 'good' });
  // Each writes how many of them run while it does, once it has met the one it is told to
  const busy = (name: string, cores: number, meet = 'sleep 0.1'): Step => ({
    name,
    cores,
    inputs: ['src'],
    run: `touch .git/busy-${name}; ${meet}; ls .git | grep -c busy- >> .git/counts; rm .git/busy-${name}`,
  });
  const most = () => Math.max(...fs.readFileSync(path.join(root, '.git/counts'), 'utf8').trim().split('\n').map(Number));
  await execFileWhileWorking('mkfifo', ['.git/first', '.git/second'], { cwd: root });
  // Neither end of a pipe opens before the other does, so a pair that does not run at once never ends
  const pairs = ['first', 'second'].flatMap((pipe) => [
    busy(`${pipe}-in`, 1, `echo > .git/${pipe}`),
    busy(`${pipe}-out`, 1, `cat .git/${pipe}`),
  ]);
  const all = Object.fromEntries(pairs.map(({ name }) => [name, 'passed']));
  expect(await run(root, pairs, { cores: 2 })).toEqual(all);
  expect(most()).toBeLessThanOrEqual(2);

  fs.rmSync(path.join(root, '.git/counts'));
  await run(
    root,
    ['e', 'f', 'g'].map((name) => busy(name, 8)),
    { cores: 4 },
  );
  expect(most(), 'one that wants more cores than there are runs alone').toBe(1);
});

it('looks how many cores there are once for all the steps that wait, so many of them cost no more', async () => {
  const root = await repository({ 'src/a.txt': 'good' });
  const steps = Array.from({ length: 12 }, (_, number): Step => ({ ...check, name: `check-${number}` }));
  const [passes, here] = [path.join(root, '.git/passes'), path.join(root, '.git/here')];
  let looks = 0;
  const cores = () => ++looks && 1;
  await new Runner(steps, { root, passes, here }).run(steps, { cores, logs: path.join(here, 'logs'), onEnd: () => {} });
  expect(looks, 'as it starts, and as each of them ends').toBe(steps.length + 1);
});

it('tells a command how many cores it got, by the option its step names', async () => {
  const root = await repository({ 'src/a.txt': 'good' });
  await run(root, [{ name: 'suite', run: 'echo', inputs: ['src'], cores: 8, coresOption: '--workers' }], { cores: 3 });
  expect(fs.readFileSync(path.join(root, '.git/here/logs/suite.log'), 'utf8')).toBe('$ echo --workers=3\n--workers=3\n');
});

it('refuses steps that need each other', async () => {
  const root = await repository({ 'src/a.txt': 'good' });
  await expect(
    run(root, [
      { ...check, after: ['other'] },
      { ...check, name: 'other', after: ['check'] },
    ]),
  ).rejects.toThrow('needs itself');
});

it.runIf(process.platform === 'darwin')('refuses a sealed step a file it does not say it reads', async () => {
  const root = await repository({ 'src/a.txt': 'good', 'secret.txt': 'good' });
  const reads = (inputs: string[]): Step => ({ name: 'check', run: 'cat src/a.txt secret.txt', inputs });
  const sealed = async (step: Step) => {
    const logs = temporary('logs');
    const runner = new Runner([step], { root, passes: temporary('store'), here: temporary('here') });
    const [result] = await runner.run([step], { cores: () => 1, sealed: true, logs, onEnd: () => {} });
    return { state: result!.state, printed: fs.readFileSync(result!.log!, 'utf8') };
  };
  expect(await sealed(reads(['src']))).toEqual({
    state: 'failed',
    printed: expect.stringContaining('secret.txt: Operation not permitted') as string,
  });
  expect((await sealed(reads(['src', 'secret.txt']))).state).toBe('passed');
  expect((await sealed({ ...reads(['src']), sourcesOfInputs: ['secret.txt'] })).state, 'what one of its inputs is built of').toBe('passed');
});
