// The app's databases driven through `@apackdev/clock`: the times of rows follow `clock.now()` (clamped against backward
// jumps), when a watch runs follows `clock.monotonic()` and `clock.after()` (unaffected by wall jumps and suspended spans),
// and closing a database before its clock leaves no timer waiting.
import * as path from 'node:path';
import { ClockController } from '@apackdev/clock';
import { TestClock } from '@apackdev/clock/testing';
import { _factsOf } from '@apackdev/sdk/runtime/internals';
import { _createRunHistory } from '@apackdev/sdk/services';
import { createRunHistory, RUN_HISTORY_RETENTION_MS } from '../../src/services/run-history.ts';
import { EarsError } from '@elmdb/ears';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabaseStore, openRunHistory } from '../../src/database/open.ts';
import { removeTempDirs, tempDir } from './fixtures.ts';

afterEach(removeTempDirs);

const TASKS = { entities: { Task: {} }, relations: {} };
const taskSchema = { dataRules: () => TASKS, rowFacts: _factsOf(TASKS) };

/** Longer than the database waits after a write before it works on what the write left to do */
const TIDIED_MS = 100;

describe('driving the databases with @apackdev/clock', () => {
  it('takes the times of rows from the wall, and when a watch runs from the time that the machine was awake', async () => {
    const startWall = 1_700_000_000_000;
    const testClock = new TestClock({ wall: startWall });
    const { ears, close } = openDatabaseStore({
      path: path.join(tempDir('ears-clock-'), 'db'),
      schema: taskSchema,
      clock: testClock.clock,
    });
    try {
      const deliveries: number[] = [];
      const watching = ears.watch(
        () => ears.query.of('Task').count(),
        (count) => {
          deliveries.push(count);
        },
      );

      // The first delivery is due at once, in a turn of the clock's
      await testClock.advance(0);
      expect(deliveries).toEqual([0]);

      expect(ears.now()).toBe(startWall);

      // Jumping wall +10 s moves `now()` and `createdAt`, and brings no watch forward
      const jumpedWall = startWall + 10_000;
      testClock.setWall(jumpedWall);
      const first = ears.create('Task', { title: 'first' });
      expect(ears.getField(first, 'createdAt')).toBe(jumpedWall);

      // Backward wall jump is clamped by `@apackdev/clock`
      testClock.setWall(startWall + 5_000);
      const second = ears.create('Task', { title: 'second' });
      expect(ears.getField(second, 'createdAt')).toBe(jumpedWall);

      // The next delivery is due a millisecond after the first of the writes, and answers for both of them
      await testClock.advance(0);
      expect(deliveries).toEqual([0]);

      // The time that the machine sleeps is none of it
      testClock.suspend();
      await testClock.advance(2_000);
      testClock.resume();
      expect(deliveries).toEqual([0]);

      const caught = watching.caughtUp();
      await testClock.advance(1);
      await caught;
      expect(deliveries).toEqual([0, 2]);

      watching.stop();
    } finally {
      close();
      expect(testClock.waiting()).toBe(0);
      testClock.close();
    }
  });

  it('reads again by itself what the database failed to read, later each time, and tells of each failure', async () => {
    const testClock = new TestClock({ wall: 1_700_000_000_000 });
    const { ears, close } = openDatabaseStore({
      path: path.join(tempDir('ears-clock-failing-'), 'db'),
      schema: taskSchema,
      clock: testClock.clock,
    });
    // elmdb says itself that a read failed, beside whoever watches
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // What the database still does after it was opened would have the watches run too
      await testClock.advance(TIDIED_MS);
      for (const code of ['IO', 'INTERNAL', 'INDEX_NOT_READY'] as const) {
        let failures = 3;
        const heard: unknown[] = [];
        const watching = ears.watch(
          () => {
            const count = ears.query.of('Task').count();
            if (failures-- > 0) throw new EarsError(code, 'the disk did not answer');
            return count;
          },
          { next: (count) => heard.push(count), error: (error) => heard.push((error as EarsError).code) },
        );
        await testClock.advance(0);
        expect(heard).toEqual([code]);
        await testClock.advance(49);
        expect(heard).toEqual([code]);
        await testClock.advance(1);
        expect(heard).toEqual([code, code]);
        await testClock.advance(100);
        expect(heard).toEqual([code, code, code]);
        // No commit came in between
        await testClock.advance(200);
        expect(heard).toEqual([code, code, code, 0]);
        await testClock.advance(60_000);
        expect(heard).toHaveLength(4);
        watching.stop();
      }

      // One that is stopped before it could be told hears nothing, and is not read again
      let reads = 0;
      const told = vi.fn();
      const stopped = ears.watch(
        () => {
          reads++;
          stopped.stop();
          throw new EarsError('IO', 'the disk did not answer');
        },
        { next: told, error: told },
      );
      await testClock.advance(60_000);
      expect([reads, told.mock.calls]).toEqual([1, []]);
    } finally {
      errors.mockRestore();
      close();
      expect(testClock.waiting()).toBe(0);
      testClock.close();
    }
  });

  it('leaves nothing waiting once a watch is stopped, nor when the database closes before the clock', async () => {
    const testClock = new TestClock({ wall: 1_700_000_000_000 });
    const { ears, close } = openDatabaseStore({
      path: path.join(tempDir('ears-clock-close-'), 'db'),
      schema: taskSchema,
      clock: testClock.clock,
    });
    const deliveries: number[] = [];
    const watching = ears.watch(
      () => ears.query.of('Task').count(),
      (count) => {
        deliveries.push(count);
      },
    );
    await testClock.advance(0);
    expect(deliveries).toEqual([0]);

    // A write has the watch wait for its turn, and the database for a while to tidy up in
    ears.create('Task', { title: 'pending-watch' });
    const waiting = testClock.waiting();
    expect(waiting).toBeGreaterThan(0);
    watching.stop();
    expect(testClock.waiting()).toBe(waiting - 1);
    await testClock.advance(TIDIED_MS);
    expect(testClock.waiting()).toBe(0);
    expect(deliveries).toEqual([0]);

    // Closed while a watch still waits, the database takes it along
    ears.watch(
      () => ears.query.of('Task').count(),
      (count) => {
        deliveries.push(count);
      },
    );
    await testClock.advance(0);
    ears.create('Task', { title: 'after-second-watch' });
    expect(testClock.waiting()).toBeGreaterThan(0);

    close();
    expect(testClock.waiting()).toBe(0);
    await testClock.advance(TIDIED_MS);
    expect(deliveries).toEqual([0, 1]);
    expect(() => testClock.close()).not.toThrow();
  });

  it('drives openRunHistory and _createRunHistory timestamps and ids with the supplied clock', async () => {
    const startWall = 1_700_123_456_000;
    const testClock = new TestClock({ wall: startWall });
    const runs = openRunHistory(path.join(tempDir('runs-clock-'), 'runs'), { clock: testClock.clock });
    try {
      const history = _createRunHistory(runs.ears);
      const first = history.start({ kind: 'flow', label: 'first-flow', flowId: 'Flow-1' });
      expect(first.startedAt).toBe(startWall);
      expect(first.id).toBe(`RunNode-${startWall.toString(36).padStart(9, '0')}0000`);
      expect(runs.ears.getField(first.id, 'createdAt')).toBe(startWall);

      await testClock.advance(2_500);
      history.finish(first.id, 'completed');
      expect(history.get(first.id)?.completedAt).toBe(startWall + 2_500);

      const second = history.start({ kind: 'flow', label: 'second-flow', flowId: 'Flow-2' });
      expect(second.startedAt).toBe(startWall + 2_500);

      await testClock.advance(5_000);
      history.stopActive();
      expect(history.get(second.id)).toMatchObject({ status: 'stopped', completedAt: startWall + 7_500 });

      // Retention pruning in `createRunHistory` uses `runs.now()` rather than bare `Date.now()`
      testClock.setWall(startWall + 2_500 + RUN_HISTORY_RETENTION_MS + 1);
      const reopened = createRunHistory(runs.ears);
      expect(reopened.get(first.id)).toBeUndefined();
      expect(reopened.get(second.id)).toBeDefined();
    } finally {
      runs.close();
      expect(testClock.waiting()).toBe(0);
      testClock.close();
    }
  });

  it('works with a live ClockController and leaves no timers after close', async () => {
    const controller = new ClockController();
    const { ears, close } = openDatabaseStore({
      path: path.join(tempDir('ears-live-clock-'), 'db'),
      schema: taskSchema,
      clock: controller.clock,
    });
    try {
      const counts: number[] = [];
      const watching = ears.watch(
        () => ears.query.of('Task').count(),
        (count) => {
          counts.push(count);
        },
      );
      await watching.caughtUp();
      ears.create('Task', { title: 'live' });
      await watching.caughtUp();
      expect(counts).toEqual([0, 1]);
      watching.stop();
    } finally {
      close();
      expect(controller.waiting()).toBe(0);
      controller.close();
    }
  });
});
