// What a person does with pages in the real app, over two launches on the same data: what was typed is there after the app was
// closed, a page moves under another by the keys, goes to the trash and comes back to where it was. A hundred more of them
// leave the chat its half of the window.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAppDriver, launchApp, waitForAppReady, type LaunchedApp } from '@apackdev/testing';
import { canvasOf, PAGES, panelOf, roomUnderTree, rowOf, textOf, titleOf, treeOf } from '../pages-window.ts';

/** Makes a page and types into it, as a person does: its name first, which is selected, and then its text */
async function write(page: Page, name: string, words: string) {
  await panelOf(page).getByRole('button', { name: 'New page', exact: true }).click();
  await expect(titleOf(page)).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(textOf(page)).toBeFocused();
  await page.keyboard.type(words);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
}

test('a page outlives the app, moves under another, comes back from the trash, and many leave the chat its height', async () => {
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`). None keeps Chromium's
  // profile: the second launch reads what the backend stored
  test.setTimeout(0);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pages-'));
  let app: LaunchedApp | undefined;
  const open = async () => {
    app = await launchApp({ userDataDir, logFile: test.info().outputPath(`app-${Date.now()}.log`) });
    await waitForAppReady(app.page);
    const driver = createAppDriver(app.page, test.info().outputDir, app.app.process().pid);
    await driver.navigate(PAGES);
    return { page: app.page, driver };
  };
  const close = async () => {
    await app?.close({ keepProfile: false });
    app = undefined;
  };
  try {
    const { page: first } = await open();
    await write(first, 'Recipes', 'What we cook');
    await write(first, 'Bread', 'Flour, water and time');
    await close();

    const { page, driver } = await open();
    await rowOf(page, 'Bread').click();
    await expect(titleOf(page)).toHaveValue('Bread');
    await expect(textOf(page)).toHaveText('Flour, water and time');
    expect(await roomUnderTree(page), 'it takes the rest of the panel, and has nothing to scroll there').toBe(0);

    await rowOf(page, 'Bread').click();
    await treeOf(page).press('Alt+ArrowRight');
    await expect(rowOf(page, 'Bread')).toHaveAttribute('aria-level', '2');

    await treeOf(page).press('Delete');
    await expect(rowOf(page, 'Bread')).toHaveCount(0);
    await panelOf(page)
      .getByRole('button', { name: /^Trash/ })
      .click();
    await page.getByRole('button', { name: 'Restore Bread' }).click();
    await expect(rowOf(page, 'Bread')).toHaveAttribute('aria-level', '2');
    await rowOf(page, 'Bread').click();
    await expect(textOf(page)).toHaveText('Flour, water and time');

    // How many rows there are decides nothing about the window's height. Where it does, all of them are laid out again for each
    // letter typed beside them
    await expect(canvasOf(page)).toBeVisible();
    const canvas = await canvasOf(page).boundingBox();
    await driver.ask(PAGES, 'addPages', { files: Array.from({ length: 100 }, (_, at) => ({ name: `Page ${at}.md`, text: '' })) });
    await expect(rowOf(page, 'Page 99')).toBeAttached();
    expect(await canvasOf(page).boundingBox(), 'a long list takes no height from the chat').toEqual(canvas);
  } finally {
    await close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
