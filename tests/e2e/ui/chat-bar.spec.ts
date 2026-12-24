import { test, expect } from '@apackdev/testing';

// What stands beside what is a matter of layout, which only a real window works out
test('cuts the name of the open thread off where the bar under the chat has no room for it', async ({ app, appPage }) => {
  await app.waitForSurface('default-setup/threads');
  await app.navigate('default-setup/threads');
  const topic = `A name longer than the bar is wide, ${'and then longer '.repeat(15)}still`;
  const made = await app.ask('default-setup/threads', 'create', { topic });
  if (!made.ok) throw new Error(made.failure.message);
  await app.sendEvent({
    type: 'SEND_TO_SURFACE',
    surface: 'default-setup/threads',
    events: [{ type: 'OPEN_THREAD_CHAT', threadId: made.value }],
  });

  const title = appPage.getByRole('button', { name: `${topic}: show its artifacts` });
  await expect(title).toBeVisible();
  const newThread = appPage.getByRole('region', { name: 'Chat', exact: true }).getByRole('button', { name: /^New\s+thread$/ });
  const edges = async () => {
    const [name, next] = [await title.boundingBox(), await newThread.boundingBox()];
    return { end: name!.x + name!.width, start: next!.x };
  };
  await expect.poll(async () => (({ end, start }) => end <= start)(await edges()), 'the name ends before the button after it').toBe(true);
  expect(await title.locator('span').evaluate((name) => name.scrollWidth > name.clientWidth), 'and what is left out is marked').toBe(true);
});
