// What `npm run measure` reads of the machine and of a run, and what it says of a series. The command over it is
// `scripts/measure.ts`.
import * as os from 'node:os';
import { Worker } from 'node:worker_threads';

const total = (numbers: readonly number[]) => numbers.reduce((sum, each) => sum + each, 0);

/** The CPU time of all cores since the machine started */
export interface CpuTime {
  readonly idle: number;
  readonly total: number;
}

export const cpuTime = (cpus: readonly { readonly times: Readonly<Record<string, number>> }[] = os.cpus()): CpuTime => ({
  idle: total(cpus.map(({ times }) => times.idle!)),
  total: total(cpus.flatMap(({ times }) => Object.values(times))),
});

/**
 * The share of the machine that was idle between two readings. Not from the load average, which lags: it still reads
 * high minutes after the machine went quiet
 */
export function idleShare(before: CpuTime, after: CpuTime): number {
  // A broken reading and not a busy machine: whoever waits for quiet would wait for ever
  if (after.total <= before.total) throw new Error('The CPU counters did not move between two readings');
  return (after.idle - before.idle) / (after.total - before.total);
}

/** Keeps `count` cores busy until it is disposed of. Threads, so they end with this process however it ends */
export function holdCores(count: number): AsyncDisposable {
  const loops = Array.from({ length: count }, () => new Worker('for (;;);', { eval: true }));
  return {
    [Symbol.asyncDispose]: async () => {
      await Promise.all(loops.map((loop) => loop.terminate()));
    },
  };
}

export interface Summary {
  readonly runs: number;
  readonly median: number;
  readonly min: number;
  readonly max: number;
}

export function summarise(series: readonly number[]): Summary {
  if (series.length === 0) throw new Error('A series of no runs has no median');
  const sorted = series.toSorted((one, other) => one - other);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return { runs: sorted.length, median: total(middle) / middle.length, min: sorted[0]!, max: sorted.at(-1)! };
}

/** How much more B took than A: the median over the pairs, each of which ran under the same conditions */
export function pairedDifference(a: readonly number[], b: readonly number[]): { readonly by: number; readonly share: number } {
  if (a.length !== b.length) throw new Error(`Two series that ran in turns are as long as each other, not ${a.length} and ${b.length}`);
  return {
    by: summarise(a.map((each, at) => b[at]! - each)).median,
    share: summarise(a.map((each, at) => (b[at]! - each) / each)).median,
  };
}

/**
 * The work a run did: the CPU that it and what it started spent, and the instructions it retired, which load does not
 * move: a loop retired 0.07% more on a full machine than on an idle one while it took twice as long (2026-11-07).
 * `TIME` counts the instructions of the command's own process, and `PERF` also those of what it started
 */
export interface Work {
  readonly instructions?: number;
  readonly cpuMs?: number;
}

/** What `perf stat` is asked to count, as `workOf` reads it */
export const PERF = ['perf', 'stat', '-x,', '-e', 'instructions:u,task-clock'] as const;
export const TIME = ['/usr/bin/time', '-l'] as const;

/** Reads the work out of what `TIME` or `PERF` wrote after a command's own output, and answers that output without it */
export function workOf(output: string): { readonly work: Work; readonly rest: string } {
  const number = (text: string | undefined) => (text === undefined ? undefined : Number(text));
  const report = /^\s*[\d.]+ real\s+([\d.]+) user\s+([\d.]+) sys\s*$/m.exec(output);
  if (report) {
    const instructions = /^\s*(\d+)\s+instructions retired\s*$/m.exec(output.slice(report.index))?.[1];
    return {
      work: { instructions: number(instructions), cpuMs: Math.round((Number(report[1]) + Number(report[2])) * 1000) },
      rest: output.slice(0, report.index).trimEnd(),
    };
  }
  // A counter that the machine lacks reads `<not supported>`
  const counted = (event: string) => number(new RegExp(`^(\\d[\\d.]*),[^,]*,${event}`, 'm').exec(output)?.[1]);
  return {
    work: { instructions: counted('instructions'), cpuMs: counted('task-clock') },
    rest: output.replaceAll(/^[^,\n]*,[^,\n]*,(instructions|task-clock)[^\n]*\n?/gm, '').trimEnd(),
  };
}

/** The most often a command fails that failed `failures` times in `trials`, at 95% confidence: 45% after 5 clean trials */
export function highestRate(failures: number, trials: number): number {
  if (failures === 0) return 1 - 0.05 ** (1 / trials);
  // Wilson's interval
  const z = 1.96;
  const observed = failures / trials;
  const centre = observed + (z * z) / (2 * trials);
  const half = z * Math.sqrt((observed * (1 - observed)) / trials + (z * z) / (4 * trials * trials));
  return Math.min(1, (centre + half) / (1 + (z * z) / trials));
}

export interface Failure {
  readonly code: number;
  readonly output: string;
}

/** Failures that ended alike, by their last lines without what differs from run to run, the most frequent first */
export function groupFailures(failures: readonly Failure[]): { readonly alike: string; readonly failures: readonly Failure[] }[] {
  const alike = ({ code, output }: Failure) =>
    `exit ${code}: ${output
      .trim()
      .split('\n')
      .slice(-3)
      .map((line) => line.trim())
      .join(' ⏎ ')
      .replaceAll(/(\/[^\s:)'"]+)+/g, (file) => `…/${file.split('/').at(-1)}`)
      .replaceAll(/\d+(\.\d+)?/g, 'N')}`;
  return [...Map.groupBy(failures, alike)]
    .map(([name, group]) => ({ alike: name, failures: group }))
    .sort((one, other) => other.failures.length - one.failures.length);
}
