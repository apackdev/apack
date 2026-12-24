import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/testing';

// What stands beside what is a matter of layout, which only a real window works out

const chatIn = (page: Page) => page.getByRole('region', { name: 'Chat', exact: true });
const newThreadIn = (page: Page) => chatIn(page).getByRole('button', { name: /^New\s+thread$/ });

test('cuts the name of the open thread off where the bar under the chat has no room for it', async ({ app, appPage }) => {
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
  const edges = async () => {
    const [name, next] = [await title.boundingBox(), await newThreadIn(appPage).boundingBox()];
    return { end: name!.x + name!.width, start: next!.x };
  };
  await expect.poll(async () => (({ end, start }) => end <= start)(await edges()), 'the name ends before the button after it').toBe(true);
  expect(await title.locator('span').evaluate((name) => name.scrollWidth > name.clientWidth), 'and what is left out is marked').toBe(true);
});

test('is what is left of a chat that is shut, whole at the foot of the window', async ({ app, appPage }) => {
  await app.navigate('default-setup/threads');
  const chat = chatIn(appPage);
  const divider = appPage.getByRole('separator', { name: 'Resize canvas' });
  const at = async (of: typeof chat) => (await of.boundingBox())!;
  await expect(newThreadIn(appPage)).toBeVisible();

  const { x, y, width, height } = await at(divider);
  const pointer = { x: x + width / 2, y: y + height / 2 };
  await appPage.mouse.move(pointer.x, pointer.y);
  await appPage.mouse.down();
  await appPage.mouse.move(pointer.x, pointer.y - 120, { steps: 6 });
  await appPage.mouse.up();
  await expect
    .poll(async () => Math.abs((await at(divider)).y - (y - 120)), 'the edge between them stays under the pointer')
    .toBeLessThan(2);

  await divider.click();
  const foot = await appPage.evaluate(() => innerHeight);
  await expect.poll(async () => (await at(chat)).height, 'nothing but the bar is left').toBeLessThan(60);
  const [bar, button] = [await at(chat), await at(newThreadIn(appPage))];
  expect(Math.round(bar.y + bar.height)).toBe(foot);
  expect(button.y).toBeGreaterThanOrEqual(bar.y);
  expect(button.y + button.height).toBeLessThanOrEqual(foot);

  await newThreadIn(appPage).click();
  await expect.poll(async () => (await at(chat)).height, 'a new thread has room to be written in').toBeGreaterThan(180);
});
