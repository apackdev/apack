import { expect, test } from '@apackdev/tools/testing';

test('the app starts with this pack installed', async ({ app }) => {
  expect(await app.getState()).toBe('running.connected');
  // A feature with a page opens by its name, once the app has it:
  // await app.waitForSurface('notes');
  // await app.navigate('notes');
  await app.screenshot('pack');
});
