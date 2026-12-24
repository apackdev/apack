import { test, expect } from '@apackdev/testing';
import { PAGES, treeOf } from '../pages-window.ts';

// What stands beside what is a matter of layout, which only a real window works out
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
  const newThread = appPage.getByRole('region', { name: 'Chat', exact: true }).getByRole('button', { name: /^New\s+thread$/ });
  const edges = async () => {
    const [name, next] = [await title.boundingBox(), await newThread.boundingBox()];
    return { end: name!.x + name!.width, start: next!.x };
  };
  await expect.poll(async () => (({ end, start }) => end <= start)(await edges()), 'the name ends before the button after it').toBe(true);
  expect(await title.locator('span').evaluate((name) => name.scrollWidth > name.clientWidth), 'and what is left out is marked').toBe(true);
});

// What has the focus hears each key before the window does, as only the app puts them together
test('hears the keys of the chat in the middle of a message, and from another surface', async ({ app, appPage }) => {
  await app.navigate(PAGES);
  const chat = appPage.getByRole('region', { name: 'Chat', exact: true });
  const message = chat.getByRole('textbox', { name: 'Message Agent' });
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
