// What a new user goes through: the letter, the setup, and then the tour, whose ring has to be around each thing it tells of.
// Where that is only a window knows that is laid out
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import { launchApp, removeDataDir, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';

/** How far the ring is from something on each side of that, in whole pixels: less than nothing where it cuts through it */
async function gaps(ring: Locator, about: Locator) {
  const [outer, inner] = [(await ring.boundingBox())!, (await about.boundingBox())!];
  const [right, bottom] = [outer.x + outer.width - inner.x - inner.width, outer.y + outer.height - inner.y - inner.height];
  return [inner.y - outer.y, right, bottom, inner.x - outer.x].map(Math.round);
}
const EVEN = [6, 6, 6, 6];

test('shows a new user around once the app is set up, and again when they ask for it', async () => {
  // The close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`)
  test.setTimeout(0);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-tour-'));
  let app: LaunchedApp | undefined;
  try {
    app = await launchApp({ userDataDir, logFile: test.info().outputPath('app.log') });
    const { page } = app;
    await waitForAppReady(page, { state: 'onboarding.letter' });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.getByRole('button', { name: 'Get started' }).click();
    await page.getByRole('button', { name: 'Start', exact: true }).click();

    const tour = page.getByRole('dialog', { name: 'Tour' });
    const chat = page.getByRole('region', { name: 'Chat', exact: true });
    const code = page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Code' });
    const stops = [
      chat.getByRole('form', { name: 'New message' }).getByRole('presentation').first(),
      chat.getByRole('group', { name: 'Agent and mode' }),
      page.getByRole('button', { name: /^Needs you/ }),
      code,
      page.getByRole('button', { name: 'Search everything' }),
    ];
    for (const [at, about] of stops.entries()) {
      await expect(tour).toContainText(`${at + 1} of ${stops.length}`);
      await expect.poll(() => gaps(page.getByTestId('tour-ring'), about), `the ring is around stop ${at + 1}`).toEqual(EVEN);
      await expect(tour, 'its words are in the window').toBeInViewport({ ratio: 1 });
      if (about === code) await expect(code).toHaveAttribute('aria-current', 'page');
      await tour.getByRole('button', { name: at + 1 < stops.length ? 'Next' : 'Done' }).click();
    }
    await expect(tour).toBeHidden();
    await expect(code).not.toHaveAttribute('aria-current', 'page');
    await expect(chat.getByRole('textbox', { name: 'Message the agent' })).toBeFocused();

    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Take the tour');
    // The settings find it as well, by the keys it can be given
    await page.getByRole('option', { name: /^Take the tour/ }).click();
    await expect(tour).toContainText(`1 of ${stops.length}`);
    await page.keyboard.press('Escape');
    await expect(tour).toBeHidden();
  } finally {
    await app?.close({ keepProfile: false });
    await removeDataDir(userDataDir);
  }
});
