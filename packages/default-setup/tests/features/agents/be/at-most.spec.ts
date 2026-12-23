import { expect, it } from 'vitest';
import { eachAtMost } from '#features/agents/be/at-most.ts';

it('does a few at a time, and answers in the order they were given', async () => {
  let atWork = 0;
  let most = 0;
  const waits = [3, 1, 2, 0, 1];
  const results = await eachAtMost(2, waits, async (ticks) => {
    most = Math.max(most, ++atWork);
    for (let tick = 0; tick < ticks; tick++) await Promise.resolve();
    atWork--;
    return ticks * 10;
  });
  expect(results).toEqual([30, 10, 20, 0, 10]);
  expect(most).toBe(2);
  expect(await eachAtMost(2, [], async () => 1)).toEqual([]);
});
