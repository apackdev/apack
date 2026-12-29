// @vitest-environment jsdom
// The time that a tour takes: it stands still, is skipped, and ends with whoever waited for it thrown out
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { settle } from '@apackdev/sdk/testing/fe';
import { createClock } from '#extensions/tour/fe/clock.ts';
import { fillInScreen, moving, pass } from './_support/screen.ts';

let over: AbortController;
beforeEach(() => {
  fillInScreen();
  over = new AbortController();
});
afterEach(() => vi.unstubAllGlobals());

/** Waits for a time to have gone by, and answers whether it has */
function wait(clock: ReturnType<typeof createClock>, ms: number) {
  const waited = { isOver: false };
  void clock.pass(ms).then(() => {
    waited.isOver = true;
  });
  return waited;
}

it('goes by with what is seen to move meanwhile', async () => {
  const clock = createClock(over.signal);
  const element = document.createElement('div');
  const frames = [{ scale: '0 1' }, { scale: '1 1' }];
  const passing = clock.pass(500, { element, frames });
  expect(moving()).toEqual([{ element, frames, left: 500 }]);
  await pass(500);
  await passing;
  expect(moving()).toEqual([]);
});

it('stands still while it is paused, what begins meanwhile too', async () => {
  const clock = createClock(over.signal);
  const first = wait(clock, 500);
  await pass(300);
  clock.toggle();
  expect(clock.isPaused.value).toBe(true);
  const second = wait(clock, 100);
  await pass(5_000);
  expect([first.isOver, second.isOver]).toEqual([false, false]);

  clock.toggle();
  await pass(100);
  expect([first.isOver, second.isOver]).toEqual([false, true]);
  await pass(100);
  expect(first.isOver).toBe(true);
});

it('is skipped up to where it slows down again, and goes on by that', async () => {
  const clock = createClock(over.signal);
  const first = wait(clock, 500);
  clock.toggle();
  clock.skip();
  const second = wait(clock, 60_000);
  await settle();
  expect([first.isOver, second.isOver, clock.isPaused.value]).toEqual([true, true, false]);

  clock.slowDown();
  const third = wait(clock, 500);
  await pass(400);
  expect(third.isOver).toBe(false);
  await pass(100);
  expect(third.isOver).toBe(true);
});

it('ends for whoever waits for it, and is not begun again', async () => {
  const clock = createClock(over.signal);
  const waiting = clock.pass(500);
  over.abort();
  await expect(waiting).rejects.toThrow('cancelled');
  await expect(clock.pass(500)).rejects.toBe(over.signal.reason);
  expect(moving()).toEqual([]);
});
