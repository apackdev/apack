// The tour that somebody new is taken on: a copy of the app, which drives itself over made-up work. Whether it still finds
// its way only the real app can say. A stop whose button has another name by now is passed over there, and fails here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, removeDataDir, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';

/** What it says along the way, each of what is there by then */
const CAPTIONS = [
  'Three agents at work',
  'It got this one wrong',
  'The whole turn is undone',
  'Same thread, other agent',
  'This one needs you',
  'It was said three weeks ago',
  'This is a flow',
  'There is the answer',
  'All three have finished',
];

let app: LaunchedApp | undefined;
const folders: string[] = [];
const newFolder = () => {
  const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'apack-e2e-'));
  folders.push(folder);
  return folder;
};
// The close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`)
test.beforeEach(() => test.setTimeout(0));
test.afterEach(async () => {
  await app?.close({ keepProfile: false });
  app = undefined;
  for (const folder of folders.splice(0)) await removeDataDir(folder);
});

test('drives itself through all that there is to see, and leaves the copy to the person', async () => {
  app = await launchApp({ userDataDir: newFolder(), isTour: true, logFile: test.info().outputPath('app.log') });
  const { page } = app;
  const passedOver: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes("can't be shown")) passedOver.push(message.text());
  });
  const asking = page.getByRole('dialog', { name: 'Tour' });
  const card = page.getByRole('region', { name: 'Tour' });
  /** How much of the bar is full, which says how long the caption stays */
  const filled = () => card.locator('[aria-hidden="true"] > div').evaluate((bar) => bar.getBoundingClientRect().width);
  /** Where the card is, once it has come there: right beside the ring around what it talks of, and hiding nothing of that */
  const whereItIs = () =>
    card.evaluate(async (one) => {
      const ring = one.parentElement!.firstElementChild!;
      // One that goes elsewhere on its way is looked at again
      await Promise.allSettled([one, ring].flatMap((each) => each.getAnimations()).map(({ finished }) => finished));
      if (getComputedStyle(ring).opacity !== '1') return 'without a ring';
      const [a, b] = [one.getBoundingClientRect(), ring.getBoundingClientRect()];
      const gap = Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
      return gap >= 0 && gap <= 60 ? 'beside its ring' : `${gap} px off its ring`;
    });

  await asking.getByRole('button', { name: 'Start' }).click();
  for (const caption of CAPTIONS) {
    await expect(card.getByRole('heading', { name: caption })).toBeVisible();
    if (caption === CAPTIONS[0]) {
      await expect.poll(filled).toBeGreaterThan(0);
      await page.keyboard.press('Space');
      await expect(card.getByRole('button', { name: 'Look around' })).toBeVisible();
      await page.keyboard.press('Space');
      await expect(card.getByRole('button', { name: 'Pause' })).toBeVisible();
    }
    // It waits for as long as it is looked at
    await page.keyboard.press('Space');
    await expect.poll(whereItIs, { message: caption }).toBe('beside its ring');
    await expect(card, 'its words are in the window').toBeInViewport({ ratio: 1 });
    await page.keyboard.press('ArrowRight');
  }
  await expect(asking).toContainText("That's apack");
  expect(passedOver).toEqual([]);

  await asking.getByRole('button', { name: 'Look around' }).click();
  await expect(asking).toBeHidden();
  // A thread has the name of each agent that was given something in it, so the other one did take this one up
  await expect(page.getByRole('main').getByText('Typing malaga finds nothing').locator('..')).toContainText('codex');
  const chat = page.getByRole('region', { name: 'Chat', exact: true });
  await chat.getByRole('textbox', { name: 'Message the agent' }).fill('What can you do?');
  await chat.getByRole('button', { name: 'Send' }).click();
  await expect(chat).toContainText("I'm only standing in for");
});

/** The window of a copy, as it is named on the port that it opens for a debugger, like every app of a test */
async function windowIn(folder: string) {
  const [port] = fs.readFileSync(path.join(folder, 'DevToolsActivePort'), 'utf8').split('\n');
  const windows = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { id: string; url: string; title: string }[];
  const { id, title } = windows.find(({ url }) => url.includes('tour='))!;
  return { title, close: () => fetch(`http://127.0.0.1:${port}/json/close/${id}`) };
}

test('is a copy that is gone once its window or the app is closed', async () => {
  const temp = newFolder();
  const copies = () => fs.readdirSync(temp).map((name) => path.join(temp, name));
  const logFile = test.info().outputPath('app.log');
  app = await launchApp({ userDataDir: newFolder(), logFile });
  const { page } = app;
  await app.app.evaluate(({ app: electron }, folder) => electron.setPath('temp', folder), temp);

  await waitForAppReady(page, { state: 'onboarding.letter' });
  await page.getByRole('button', { name: 'Show me around' }).click();
  await expect(page.getByRole('heading', { name: 'A letter from the dev' })).toBeHidden();
  expect(copies()).toHaveLength(1);
  const copy = () => windowIn(copies()[0]!);
  // Its window is there before the pack has loaded, whose the card is
  await expect.poll(async () => (await copy()).title).toBe('apack tour');
  await (await copy()).close();
  await expect.poll(copies).toEqual([]);

  // Whoever is back goes on with setting up, and can take it again
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await waitForAppReady(page);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Take the tour');
  // The settings find it as well, by the keys it can be given
  await page.getByRole('option', { name: /^Take the tour/ }).click();
  await expect.poll(copies).toHaveLength(1);
  // It has only just begun, and hears of it all the same
  await app.close({ keepProfile: false });
  app = undefined;
  expect(copies()).toEqual([]);
  expect(fs.readFileSync(logFile, 'utf8'), 'no copy that failed or had to be ended').not.toContain('[tour]');
});
