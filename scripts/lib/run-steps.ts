// A run of the runner over this checkout, as `npm run chain` and `npm run spec` both start one: where passes are
// recorded, how many cores it may use, where its output goes, and what a person reads of a step that ended.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { PACKAGES_PREBUILT_ENV, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { holdExclusiveLockWaiting } from '@apackdev/host/exclusive-lock';
import { lockIsHeld } from '@apackdev/host/process-liveness';
import { unnamedBroker } from './broker-installed.mjs';
import { exitOnEpipe } from './exit-on-epipe.ts';
import { installRefusals, linkedFiles, writtenAt } from './installed-dependencies.ts';
import { Runner, type Result, type Step } from './runner.ts';

/** How many runs' output is kept, and for how long a pass that no run has used */
const RUNS_KEPT = 5;
const PASSES_KEPT_MS = 30 * 24 * 3_600_000;

/** What this checkout keeps for itself */
const HERE = path.join(REPO_ROOT, 'node_modules/.cache/apack-chain');
const RUNS = path.join(HERE, 'runs');

/** Something that keeps a command from running anything, which is no check's failure */
export class Refusal extends Error {}

/** Runs a command to the exit code it answers. A refusal is its message and code 2 */
export async function runCommand(command: () => Promise<number>): Promise<void> {
  exitOnEpipe();
  try {
    process.exitCode = await command();
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    process.exitCode = 2;
  }
}

let shared = process.env.APACK_CHAIN_STORE;
/** What the worktrees of the repository share: a directory in the git directory they have in common. Git is asked once */
function sharedDirectory(): string {
  const git = () => execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim();
  return (shared ??= path.resolve(REPO_ROOT, git(), 'apack-chain'));
}

/** What of the environment is for this runner or the watchdog, and decides no result */
const NO_INPUT = ['APACK_CHAIN_STORE', 'APACK_WATCHDOG', 'APACK_CEILING', PACKAGES_PREBUILT_ENV];

/** The variables that say which app is built or run, and how, which every step is given */
const deciding = () =>
  Object.keys(process.env)
    .filter((name) => /^(APACK_|NODE_ENV$|NODE_OPTIONS$)/.test(name) && !NO_INPUT.includes(name))
    .sort();

/** Forgets those this process was started with, for steps that come out the same whoever asks for them */
export const forgetCaller = (): void => deciding().forEach((name) => delete process.env[name]);

const BROKER = 'APACK_TERMINAL_BINARY';

/** What a result depends on besides the files here: those variables, and what was built in another checkout */
function environment(): string {
  const variables = deciding().filter((name) => name !== BROKER);
  return JSON.stringify([...variables.map((name) => `${name}=${process.env[name]}`), ...linkedFiles(REPO_ROOT)]);
}

/**
 * The broker that is named, with when it was built: a check may run it, and no build does. A build made with one named is
 * then the build that `npm run packages:ensure` looks for, which is told of none (`forgetCaller`)
 */
const brokerRun = (): string | undefined => process.env[BROKER] && writtenAt(process.env[BROKER]);

/** Refuses checks of an app that has no broker to run: a spec that needs one is skipped then, or fails as `terminal.ERROR` */
export function brokerNamedOrRefuse(): void {
  const refusal = unnamedBroker(REPO_ROOT, process.env[BROKER]);
  if (refusal !== undefined) throw new Refusal(refusal);
}

/** A runner over `steps` in this checkout. Refuses an install that is not what the lockfile pins */
export function openRunner(steps: readonly Step[]): Runner {
  const refusals = installRefusals(REPO_ROOT);
  if (refusals.length > 0) throw new Refusal(refusals.join('\n'));
  return new Runner(steps, {
    root: REPO_ROOT,
    passes: path.join(sharedDirectory(), 'passes'),
    here: path.join(HERE, 'last'),
    environment: environment(),
    checkEnvironment: brokerRun(),
    // Those a step reads are built before it, and that it reads others is for `--sealed` to find
    env: { [PACKAGES_PREBUILT_ENV]: '1' },
  });
}

/** Has this checkout to itself, once whoever has it is done: two runs would build into the same directories */
export const holdCheckout = (what: string): Promise<Disposable> =>
  holdExclusiveLockWaiting({
    file: path.join(HERE, 'chain.lock'),
    what,
    wait: true,
    onWait: (holder) => console.log(`Waiting for ${holder}, which is at work in this checkout`),
    refuse: (holder) => new Refusal(`${holder} holds this checkout and has stopped working`),
  });

/** The pids of those that said here that they are at work, as `run` or as `alone`, and still are */
function atWork(as: 'run' | 'alone'): number[] {
  const dir = path.join(sharedDirectory(), 'at-work');
  return fs.readdirSync(dir).flatMap((name) => {
    const [kind, pid] = name.split('-');
    if (kind !== as || Number(pid) === process.pid) return [];
    if (lockIsHeld(Number(pid))) return [Number(pid)];
    fs.rmSync(path.join(dir, name), { force: true });
    return [];
  });
}

/** Says that this process is at work, until it is disposed of or ends */
function sayAtWork(as: 'run' | 'alone'): Disposable {
  const file = path.join(sharedDirectory(), 'at-work', `${as}-${process.pid}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '');
  const end = () => fs.rmSync(file, { force: true });
  process.on('exit', end);
  return { [Symbol.dispose]: end };
}

/** Waits for the others at work as `as` to end */
async function othersEnd(as: 'run' | 'alone', onWait: (who: string) => void): Promise<void> {
  for (let others = atWork(as), told = false; others.length > 0; others = atWork(as)) {
    if (!told) onWait(`${as === 'run' ? 'the checks' : 'what is being timed'} at work in another worktree (pid ${others.join(', ')})`);
    told = true;
    await sleep(1_000);
  }
}

/** Has the machine to itself, for something that is timed: waits for the runs at work, and none starts meanwhile */
export async function holdMachine(onWait: (who: string) => void): Promise<Disposable> {
  const mine = sayAtWork('alone');
  await othersEnd('run', onWait);
  return mine;
}

/** Joins the runs at work on this machine. It answers how many cores this one may keep busy: all, shared evenly */
async function joinRuns(): Promise<() => number> {
  for (;;) {
    const mine = sayAtWork('run');
    if (atWork('alone').length === 0) return () => Math.max(1, Math.floor(os.availableParallelism() / (1 + atWork('run').length)));
    mine[Symbol.dispose]();
    await othersEnd('alone', (who) => console.log(`Waiting for ${who}`));
  }
}

/** Removes the output of all but the last runs, and the passes no run has used for a month */
function removeOld(): void {
  const runs = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).sort() : [];
  for (const run of runs.slice(0, -RUNS_KEPT)) fs.rmSync(path.join(RUNS, run), { recursive: true, force: true });
  const passes = path.join(sharedDirectory(), 'passes');
  for (const pass of fs.readdirSync(passes)) {
    const usedAt = fs.statSync(path.join(passes, pass), { throwIfNoEntry: false })?.mtimeMs ?? Date.now();
    if (Date.now() - usedAt > PASSES_KEPT_MS) fs.rmSync(path.join(passes, pass), { force: true });
  }
}

export interface RunOptions {
  /** How many cores to keep busy, rather than what the machine has */
  readonly cores?: number;
  readonly force?: boolean;
  readonly keepGoing?: boolean;
  readonly sealed?: boolean;
  readonly onEnd?: (result: Result) => void;
}

/** Runs `named` and what they need, says how each ended and what it all came to, and answers how each ended */
export async function runSteps(
  runner: Runner,
  named: readonly Step[],
  { cores, onEnd = report, ...options }: RunOptions,
): Promise<Result[]> {
  const startedAt = Date.now();
  const run = `${new Date(startedAt)
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replaceAll(':', '-')}-${process.pid}`;
  const shared = await joinRuns();
  const results = await runner.run(named, {
    ...options,
    cores: cores === undefined ? shared : () => cores,
    logs: path.join(RUNS, run),
    onEnd,
  });
  removeOld();

  const ended = (state: Result['state']) => results.filter((result) => result.state === state);
  const spent = results.reduce((sum, result) => sum + result.cpuSeconds, 0);
  console.log(
    `${ended('passed').length} passed, ${ended('cached').length} had passed before on the same content,`
      + ` in ${((Date.now() - startedAt) / 1000).toFixed(0)}s (${spent.toFixed(0)}s CPU, load ${os.loadavg()[0]!.toFixed(0)})`,
  );
  if (ended('changed while it ran').length > 0)
    console.log(`Run it again: ${ended('changed while it ran').length} ran over files that changed`);
  for (const { step, log } of ended('failed')) console.log(`❌ ${step.name} failed. All it printed: ${path.relative(process.cwd(), log!)}`);
  return results;
}

/** Whether a run says that everything it was asked is right */
export const allPassed = (results: readonly Result[]) => results.every(({ state }) => state === 'passed' || state === 'cached');

const seconds = (value: number) => `${value.toFixed(1)}s`.padStart(8);
/** Of a step too short to have been read, nothing */
const cpu = (value: number) => (value === 0 ? '' : `${value.toFixed(1)}s CPU`).padStart(12);

/** What is said as a step ends: nothing for one that did not have to run, and of a failure the end of its output */
export function report({ step, state, seconds: took, cpuSeconds, log, changed }: Result, note = ''): void {
  if (state === 'cached') return;
  if (state === 'failed') {
    const lines = fs.readFileSync(log!, 'utf8').trimEnd().split('\n');
    console.log(`\n${lines.length > 80 ? '…\n' : ''}${lines.slice(-80).join('\n')}\n`);
  }
  console.log(`  ${state === 'failed' ? '❌ failed' : '✅ passed'} ${seconds(took)}${cpu(cpuSeconds)}  ${step.name}${note}`);
  if (changed) console.log(`     but ${changed.join(', ')} changed while it ran, so it says nothing about what is here now`);
}
