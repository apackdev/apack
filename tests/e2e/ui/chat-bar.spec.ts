import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';
import { PAGES, treeOf } from '../pages-window.ts';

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

  const title = appPage.getByRole('button', { name: `${topic}, open artifacts` });
  await expect(title).toBeVisible();
  const edges = async () => {
    const [name, next] = [await title.boundingBox(), await newThreadIn(appPage).boundingBox()];
    return { end: name!.x + name!.width, start: next!.x };
  };
  await expect.poll(async () => (({ end, start }) => end <= start)(await edges()), 'the name ends before the button after it').toBe(true);
  expect(await title.locator('span').evaluate((name) => name.scrollWidth > name.clientWidth), 'and what is left out is marked').toBe(true);
});

test('leaves the agent, its model and its mode to be pressed, however narrow the chat is', async ({ app, appPage }) => {
  await app.navigate('default-setup/threads');
  const { width, height } = await appPage.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const chosen = chatIn(appPage).getByRole('group', { name: 'Agent, model and mode' }).getByRole('button');
  await expect(chosen).toHaveCount(3);
  try {
    for (const narrow of [width, 560, 380]) {
      await appPage.setViewportSize({ width: narrow, height });
      // Whole, with nothing of it cut away by what stands around it
      for (const button of await chosen.all()) await expect(button, `at ${narrow} px`).toBeInViewport({ ratio: 1 });
    }
  } finally {
    await appPage.setViewportSize({ width, height });
  }
});

// What has the focus hears each key before the window does, as only the app puts them together
test('hears the keys of the chat in the middle of a message, and from another surface', async ({ app, appPage }) => {
  await app.navigate(PAGES);
  const chat = chatIn(appPage);
  const message = chat.getByRole('textbox', { name: 'Message the agent' });
  await message.fill('Ship it');

  const shown = [
    ['ControlOrMeta+e', chat.getByRole('region', { name: 'Threads', exact: true })],
    ['Control+Space', appPage.getByRole('dialog', { name: 'Recent threads' })],
    ['ControlOrMeta+d', appPage.getByRole('dialog', { name: 'Quick prompts' })],
  ] as const;
  for (const from of [message, treeOf(appPage)]) {
    await from.focus();
    for (const [keys, part] of shown) {
      await expect(part).toBeHidden();
      await appPage.keyboard.press(keys);
      await expect(part).toBeVisible();
      await appPage.keyboard.press(keys);
      await expect(part).toBeHidden();
      await expect(from).toBeFocused();
    }
  }
  await expect(message).toHaveText('Ship it');
});

test('opens the quick prompts at the pointer by their keys', async ({ app, appPage }) => {
  await app.navigate(PAGES);
  const { width, height } = await appPage.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  const [x, y] = [Math.round(width / 2), Math.round(height / 4)];
  await appPage.mouse.move(x, y);
  await appPage.keyboard.press('ControlOrMeta+d');
  const prompts = appPage.getByRole('dialog');
  const place = async () => {
    const box = (await prompts.boundingBox())!;
    return [Math.round(box.x + box.width / 2), Math.round(box.y)];
  };
  await expect.poll(place, 'they stand just under the pointer, their middle at it').toEqual([x, y + 6]);
  await appPage.keyboard.press('ControlOrMeta+d');
  await expect(prompts).toBeHidden();
});

test('is what is left of a chat that is shut, whole at the foot of the window', async ({ app, appPage }) => {
  await app.navigate('default-setup/threads');
  const chat = chatIn(appPage);
  const divider = appPage.getByRole('separator', { name: 'Resize main area' });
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
