import { boundEars, type EarsEngine } from '@apackdev/sdk/ears';
import { setTestWriteUnitEnforcement, testCalls } from '@apackdev/sdk/testing';
import { TestRunner } from 'vitest';

/** Allow direct fixture seeding, then require production write units for the measured writer. */
export function enforceWriterUnits() {
  const previous = setTestWriteUnitEnforcement(true);
  return {
    [Symbol.dispose]() {
      setTestWriteUnitEnforcement(previous);
    },
  };
}

/** One operation on a fresh fixture. Vitest carries the counts to the storage reporter with the test verdict. */
export function recordStorageWork(name: string, counts: Readonly<Record<string, number>>): void {
  const test = TestRunner.getCurrentTest();
  if (!test) throw new Error('Storage measurements belong to a running test');
  const meta = test.meta as { storageWork?: Record<string, Readonly<Record<string, number>>> };
  const work = (meta.storageWork ??= {});
  if (Object.hasOwn(work, name)) throw new Error(`Duplicate storage measurement "${name}"`);
  work[name] = { ...counts };
}

/** Observers swallow exceptions. Cross-check coverage against an independent call report. */
export function startStorage() {
  const calls = testCalls();
  const { admin } = boundEars() as EarsEngine;
  let observed = 0;
  let readResponseBytes = 0;
  const off = admin.observe({
    start(operation) {
      return (result) => {
        if (operation.kind !== 'read') return;
        if (result.responseBytes > 0) observed++;
        readResponseBytes += result.responseBytes;
      };
    },
  });
  try {
    calls.start();
  } catch (error) {
    off();
    throw error;
  }
  return () => {
    off();
    const report = calls.stop();
    const { read, unit, write } = report.totals;
    if (observed !== read.calls) {
      throw new Error(`EARS read response bytes unavailable for ${read.calls - observed} of ${read.calls} reads`);
    }
    const work = { readCalls: read.calls, readOps: read.ops, units: unit.calls, writeOps: unit.ops + write.ops, readResponseBytes };
    return { work, report };
  };
}

export function measureStorage<T>(run: () => T) {
  const finish = startStorage();
  let answer: T;
  let result: ReturnType<typeof finish>;
  try {
    answer = run();
  } finally {
    result = finish();
  }
  return { answer, ...result };
}

interface QueryResults {
  rows(rows: { id: string }[], fields?: readonly string[]): void;
  edges?(edges: { kind: string }[]): void;
}

/**
 * The released EARS observer omits values. Its builders share engine-local getters for bound
 * terminals, even after limit/reverse creates a new builder. Count the actual answers here,
 * including repeated rows. Never retain results or replace the query factory. Fail on API drift.
 */
export function withQueryResults<T>(results: QueryResults, run: () => T): T {
  const prototype = Object.getPrototypeOf(boundEars().query.ids([]));
  const originals: PropertyDescriptorMap = {};
  try {
    for (const name of ['pick', 'pickAll', 'pickOne', 'outEdges']) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
      if (!descriptor?.get) throw new Error(`Missing EARS v1 terminal getter: ${name}`);
      originals[name] = descriptor;
      const get = descriptor.get;
      Object.defineProperty(prototype, name, {
        ...descriptor,
        get() {
          const terminal = get.call(this);
          return (...args: unknown[]) => {
            const answer = terminal(...args);
            if (name === 'outEdges') results.edges?.(answer);
            else if (answer) results.rows(name === 'pickOne' ? [answer] : answer, args[0] as string[] | undefined);
            return answer;
          };
        },
      });
    }
    return run();
  } finally {
    Object.defineProperties(prototype, originals);
  }
}
