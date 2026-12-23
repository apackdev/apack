import { test, expect } from '@apackdev/testing';

test('the app starts with this pack installed', async ({ app }) => {
  expect(await app.getState()).toBe('running.connected');
  // Once the pack has a surface:
  // await app.waitForSurface('your-surface-id');
  // await app.navigate('your-surface-id');
  await app.screenshot('pack');
});
