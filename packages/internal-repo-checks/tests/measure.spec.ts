// What `npm run measure` says of a series of runs, and how it reads the work a run did.
import { describe, expect, it } from 'vitest';
import { cpuTime, groupFailures, highestRate, idleShare, pairedDifference, summarise, workOf } from '../../../scripts/lib/measure.ts';

describe('how idle the machine was', () => {
  const core = (idle: number, user: number, sys: number) => ({ times: { user, nice: 0, sys, idle, irq: 0 } });

  it('is read from what all cores did between two readings', () => {
    const before = cpuTime([core(1_000, 500, 0), core(1_000, 500, 0)]);
    const after = cpuTime([core(1_300, 600, 0), core(1_000, 800, 100)]);
    expect(idleShare(before, after)).toBeCloseTo(300 / 800);
  });

  it('is refused where the counters stood still, which would be waited on for ever', () => {
    const reading = cpuTime([core(1_000, 500, 0)]);
    expect(() => idleShare(reading, reading)).toThrow(/did not move/);
  });
});

describe('a series', () => {
  it('is summed up by its median and its ends, in any order', () => {
    expect(summarise([9, 1, 3])).toEqual({ runs: 3, median: 3, min: 1, max: 9 });
    expect(summarise([10, 2, 4, 8])).toEqual({ runs: 4, median: 6, min: 2, max: 10 });
  });

  it('of no runs is refused', () => {
    expect(() => summarise([])).toThrow(/no runs/);
  });

  it('is compared with another pair by pair, so a machine that got busier halfway decides nothing', () => {
    // B takes a tenth more in each pair, while the last two pairs ran on a machine three times as slow
    const { by, share } = pairedDifference([100, 100, 300, 300], [110, 110, 330, 330]);
    expect(share).toBeCloseTo(0.1);
    expect(by).toBe(20);
    expect(() => pairedDifference([1, 2], [1])).toThrow(/2 and 1/);
  });
});

describe('the work of a run', () => {
  it('is read from what macOS says of a command, after what the command said', () => {
    const output = [
      'done',
      '        1.02 real         0.80 user         0.15 sys',
      '  1234567  instructions retired',
      '  99  cycles elapsed',
    ];
    expect(workOf(output.join('\n'))).toEqual({ work: { instructions: 1_234_567, cpuMs: 950 }, rest: 'done' });
  });

  it('is read from what perf counts on Linux', () => {
    const output = ['done', '1234567,,instructions:u,900000,100.00,1.2,insn per cycle', '950.5,msec,task-clock:u,950500,100.00,0.9,CPUs'];
    expect(workOf(output.join('\n'))).toEqual({ work: { instructions: 1_234_567, cpuMs: 950.5 }, rest: 'done' });
  });

  it('has no count where the machine has no counter', () => {
    expect(workOf('<not supported>,,instructions:u,0,100.00,,').work).toEqual({ instructions: undefined, cpuMs: undefined });
  });
});

describe('how often a command fails', () => {
  it('is at most what its trials leave room for', () => {
    expect(highestRate(0, 5)).toBeCloseTo(0.451, 3);
    expect(highestRate(0, 60)).toBeLessThan(0.05);
    expect(highestRate(3, 10)).toBeGreaterThan(0.3);
    expect(highestRate(10, 10)).toBeLessThanOrEqual(1);
  });

  it('is said for each way it failed, whatever paths and times its output holds', () => {
    const failures = [
      { code: 1, output: '/tmp/a1/x.spec.ts failed after 12.5s' },
      { code: 1, output: 'Timeout calling "fetch"' },
      { code: 1, output: '/tmp/b2/x.spec.ts failed after 7s' },
    ];
    expect(groupFailures(failures).map((group) => group.failures.length)).toEqual([2, 1]);
    expect(groupFailures([failures[0]!, { ...failures[2]!, code: 2 }])).toHaveLength(2);
  });
});
