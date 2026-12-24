// What a person does with pages in the real app, over two launches on the same data: what was typed is there after the app was
// closed, a page moves under another by the keys, goes to the trash and comes back to where it was. However many there are,
// what is typed beside them is as quick, and a chat that is shut keeps its bar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createAppDriver, launchApp, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';
import { PAGES, panelOf, roomUnderTree, rowOf, textOf, titleOf, treeOf } from '../pages-window.ts';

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

/**
 * How often a scrollbar came or went in the window while something was done, out of the browser's own trace. A list that is
 * laid out as tall as all its rows has none for as long. Nothing else tells of it: each box is as it was afterwards
 */
async function scrollbarsChanged(page: Page, act: () => Promise<unknown>): Promise<number> {
  const browser = await page.context().newCDPSession(page);
  let changed = 0;
  let isComplete = false;
  browser.on('Tracing.dataCollected', ({ value }) => {
    changed += JSON.stringify(value).split('"Scrollbar changed"').length - 1;
  });
  browser.on('Tracing.tracingComplete', () => {
    isComplete = true;
  });
  await browser.send('Tracing.start', {
    traceConfig: { includedCategories: ['disabled-by-default-devtools.timeline.invalidationTracking'], excludedCategories: ['*'] },
  });
  await act();
  // Lays out what isn't yet
  await page.evaluate(() => document.body.offsetHeight);
  await browser.send('Tracing.end');
  await expect.poll(() => isComplete, 'the browser has handed over its trace').toBe(true);
  await browser.detach();
  return changed;
}

test('a page outlives the app, moves under another, comes back from the trash, and many leave the rest of the window alone', async () => {
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`). None keeps Chromium's
  // profile: the second launch reads what the backend stored
  test.setTimeout(0);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pages-'));
  let app: LaunchedApp | undefined;
  const open = async () => {
    app = await launchApp({ userDataDir, logFile: test.info().outputPath(`app-${Date.now()}.log`) });
    await waitForAppReady(app.page);
    // The size that the suite's fixture gives a window. On a small screen a few pages would fill the list already
    await app.page.setViewportSize({ width: 1400, height: 900 });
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

    const asTheyCame = await scrollbarsChanged(page, async () => {
      await driver.ask(PAGES, 'addPages', { files: Array.from({ length: 100 }, (_, at) => ({ name: `Page ${at}.md`, text: '' })) });
      await expect(rowOf(page, 'Page 99')).toBeAttached();
    });
    expect(asTheyCame, 'the list is longer than its place').toBeGreaterThan(0);
    const asOneTypes = await scrollbarsChanged(page, async () => {
      await textOf(page).press('!');
      await expect(textOf(page)).toContainText('!');
    });
    expect(asOneTypes, 'a letter typed beside it never has it laid out as tall as all its rows').toBe(0);

    await page.getByRole('separator', { name: 'Resize main area' }).click();
    const chat = page.getByRole('region', { name: 'Chat', exact: true });
    await expect.poll(async () => (await chat.boundingBox())!.height, 'the chat is shut').toBeLessThan(60);
    await expect(chat, 'its bar stays in the window, however long the list').toBeInViewport({ ratio: 1 });
  } finally {
    await close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
