#!/usr/bin/env node
// `npm run measure -- "<command>"`: runs a command several times and prints figures that can be quoted, the work it
// did and how long it took, with the conditions they were taken under.
//
// - **Work** is counted: the instructions a run retired and the CPU it spent. Load does not move the first, so it needs
//   no quiet machine. It sees no waiting: a sleep, or a disk, shows in the time alone. On a Mac the instructions are those
//   of the command's own process: of one that starts others, as `npm run` does, compare the CPU.
// - **A time** is what load stretches. `--latency` first waits for the runs of other worktrees to end, keeps new ones
//   from starting, and waits for the machine to be idle.
// - `--against` runs both commands in turns, since a machine that gets busier would otherwise decide the comparison.
// - `--trials` asks how often a command fails, and `--busy` what it does while that many loops hold a core each.
import { spawnSync } from 'node:child_process';
import * as os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  cpuTime,
  groupFailures,
  highestRate,
  holdCores,
  idleShare,
  pairedDifference,
  PERF,
  summarise,
  TIME,
  workOf,
  type Summary,
  type Work,
} from './lib/measure.ts';
import { holdMachine, Refusal, runCommand } from './lib/run-steps.ts';
import { runWatched } from './lib/watched-spawn.ts';

const HELP = `npm run measure -- [options] "<command>"

  --runs <n>       how many times it runs, 5 unless said
  --against "<b>"  compare with another command, the two in turns
  --trials <n>     run it n times and say how often it failed, and how
  --latency        a question about time: wait for the machine to be idle, and keep other runs from starting
  --idle <share>   how idle that is, in percent: 70 unless said
  --busy <n>       keep n cores busy meanwhile
  --force          with --latency, do not wait; the figures say so`;

/** How long `--latency` waits for the machine to be idle */
const QUIET_WITHIN_MS = 10 * 60_000;

interface Run {
  readonly code: number;
  readonly output: string;
  readonly ms: number;
  /** How many of the machine's cores were at work meanwhile, whoever's work it was */
  readonly cores: number;
  readonly work: Work;
}

/** What a run is started by so that its work is counted, or nothing where this machine cannot */
function counter(): typeof TIME | typeof PERF | undefined {
  if (process.platform === 'darwin') return TIME;
  const [perf, ...args] = PERF;
  // A virtual machine often has the program and no counter
  const probe = spawnSync(perf, [...args, 'true'], { encoding: 'utf8' });
  return probe.status === 0 && workOf(probe.stderr).work.instructions !== undefined ? PERF : undefined;
}

function readOptions() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        runs: { type: 'string', default: '5' },
        trials: { type: 'string', default: '0' },
        busy: { type: 'string', default: '0' },
        idle: { type: 'string', default: '70' },
        against: { type: 'string' },
        latency: { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    });
    const number = (name: 'runs' | 'trials' | 'busy' | 'idle', least: number) => {
      if (!(Number(values[name]) >= least)) throw new Error(`--${name} takes a number from ${least}, not ${values[name]}`);
      return Number(values[name]);
    };
    const [command, ...others] = positionals;
    if (!values.help && (command === undefined || others.length > 0)) throw new Error('Name one command, in quotes');
    if (values.against !== undefined && values.trials !== '0') throw new Error('--against compares times and --trials counts failures');
    return {
      ...values,
      command: command!,
      runs: number('runs', 1),
      trials: number('trials', 0),
      busy: number('busy', 0),
      idle: number('idle', 0) / 100,
    };
  } catch (error) {
    throw new Refusal(`${(error as Error).message}\n\n${HELP}`);
  }
}

const percent = (share: number) => `${Math.round(share * 100)}%`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const signed = (value: number, text: string) => `${value >= 0 ? '+' : ''}${text}`;
const inUnits = (value: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 }).format(value);
const spread = ({ min, max, median, runs }: Summary, say: (value: number) => string) =>
  `${say(median)} median of ${runs}${min === max ? '' : ` (${say(min)}-${say(max)})`}`;

await runCommand(async () => {
  const options = readOptions();
  const { command, against, runs, trials, busy, force } = options;
  if (options.help) {
    console.log(HELP);
    return 0;
  }
  const wrapper = counter();
  // Where no work can be counted the time is the only answer there is
  const isTimed = (options.latency || wrapper === undefined) && !force && busy === 0;
  await using _loops = holdCores(busy);
  using _machine = isTimed ? await holdMachine((others) => console.log(`Waiting for ${others}`)) : undefined;

  /** How idle the machine was, read between runs: during one it is the command that keeps it busy */
  const idles: number[] = [];
  const readIdle = async () => {
    const before = cpuTime();
    await sleep(250);
    idles.push(idleShare(before, cpuTime()));
    return idles.at(-1)!;
  };
  for (const startedAt = Date.now(); (await readIdle()) < options.idle && isTimed; await sleep(5_000)) {
    if (Date.now() - startedAt > QUIET_WITHIN_MS)
      throw new Refusal(
        `The machine stayed busier than ${percent(options.idle)} idle for ${QUIET_WITHIN_MS / 60_000} minutes, so a time taken now is the`
          + " machine's and not the command's. Without --latency its work is counted, which needs no idle machine",
      );
    if (idles.length === 1) console.log(`Waiting for the machine to be ${percent(options.idle)} idle: it is ${percent(idles[0]!)}`);
  }
  idles.splice(0, idles.length - 1);

  const run = async (line: string): Promise<Run> => {
    let output = '';
    const before = cpuTime();
    const { code, seconds: took } = await runWatched(wrapper ? [...wrapper, 'sh', '-c', line] : ['sh', '-c', line], {
      output: (chunk) => (output += String(chunk)),
    });
    const cores = (1 - idleShare(before, cpuTime())) * os.availableParallelism();
    await readIdle();
    const { work, rest } = workOf(output);
    return { code, output: rest, ms: took * 1000, cores, work };
  };

  /** What the machine was doing meanwhile, and the day */
  const conditions = () => {
    const [low, high] = [Math.min(...idles), Math.max(...idles)];
    const said = busy > 0 ? `with ${busy} cores held busy, ${percent(low)}-${percent(high)} idle` : `${percent(low)} idle`;
    const notes = [force ? 'forced' : '', busy === 0 && low < options.idle ? `below the ${percent(options.idle)} a time needs` : ''];
    return `${[said, ...notes.filter(Boolean)].join(', ')}, ${new Date().toISOString().slice(0, 10)}`;
  };

  if (trials > 0) {
    const all: Run[] = [];
    while (all.length < trials) all.push(await run(command));
    const failures = all.filter(({ code }) => code !== 0);
    const rate = percent(failures.length / trials);
    const highest = percent(highestRate(failures.length, trials));
    console.log(`\n${command}\n  ${failures.length} of ${trials} failed (${rate}, at most ${highest} at 95% confidence), ${conditions()}`);
    for (const group of groupFailures(failures)) {
      console.log(`\n  ${group.failures.length}x ${group.alike.slice(0, 140)}`);
      console.log(group.failures[0]!.output.trim().split('\n').slice(-6).join('\n').replaceAll(/^/gm, '      '));
    }
    return failures.length > 0 ? 1 : 0;
  }

  const series = new Map([command, ...(against === undefined ? [] : [against])].map((line) => [line, [] as Run[]]));
  for (let round = 0; round < runs; round += 1) {
    for (const [line, done] of series) {
      const result = await run(line);
      if (result.code !== 0)
        throw new Refusal(`It failed, exit ${result.code}: ${line}\n${result.output.split('\n').slice(-20).join('\n')}`);
      done.push(result);
    }
  }
  /** One figure of every run, or nothing when a run lacks it */
  const figures = (done: readonly Run[], of: (each: Run) => number | undefined) => {
    const known = done.map(of).filter((figure) => figure !== undefined);
    return known.length === done.length ? known : undefined;
  };
  for (const [line, done] of series) {
    const instructions = figures(done, (each) => each.work.instructions);
    const cpu = figures(done, (each) => each.work.cpuMs);
    const work = [
      instructions && `${spread(summarise(instructions), inUnits)} instructions${wrapper === TIME ? ' in its own process' : ''}`,
      cpu && `${seconds(summarise(cpu).median)} CPU`,
      against && `${summarise(done.map((each) => each.cores)).median.toFixed(1)} cores busy`,
    ];
    console.log(`\n${line}\n  work  ${work.filter(Boolean).join(', ')}`);
    console.log(`  time  ${spread(summarise(done.map((each) => each.ms)), seconds)}, ${conditions()}`);
  }
  if (against !== undefined) {
    const [a, b] = [...series.values()] as [Run[], Run[]];
    const time = pairedDifference(
      a.map((each) => each.ms),
      b.map((each) => each.ms),
    );
    const work = (['instructions', 'cpuMs'] as const).flatMap((figure) => {
      const [ofA, ofB] = [a, b].map((done) => figures(done, (each) => each.work[figure]));
      const share = ofA && ofB && pairedDifference(ofA, ofB).share;
      return share === undefined ? [] : [`, ${signed(share, `${(share * 100).toFixed(1)}%`)} ${figure === 'cpuMs' ? 'CPU' : figure}`];
    });
    console.log(
      `\nThe second takes ${signed(time.by, seconds(time.by))} (${signed(time.share, percent(time.share))})${work.join('')}: the median of ${runs} pairs`,
    );
  }
  return 0;
});
