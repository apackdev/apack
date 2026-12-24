// What reaches the running app from outside it, through the real main process: the app launched again, a link another
// program opened, and a site in the in-app browser asking for the clipboard. Each crosses from Electron's own events or
// Chromium's permission checks into a window, which no unit test holds together.
import type { ElectronApplication } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';
import { openSite } from '../site-in-browser.ts';

const LINK = 'apack://install?pack=acme%2Fmemos%40v1.0.0';

const windowCount = (electronApp: ElectronApplication) => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test('the app launched again brings back the window it has', async ({ appPage, electronApp }) => {
  const before = await windowCount(electronApp);
  await electronApp.evaluate(({ app }) => {
    app.emit('second-instance', {}, [], '');
  });
  // The link's question arrives through the same window lookup, so once it shows, a second window would be there too
  await electronApp.evaluate(({ app }, link) => {
    app.emit('second-instance', {}, ['apack', link], '');
  }, LINK);
  const question = appPage.getByRole('alertdialog', { name: 'Install memos?' });
  await expect(question).toBeVisible();

  expect(await windowCount(electronApp)).toBe(before);
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toBeHidden();
});

test('an install link asks before anything is fetched or installed', async ({ app, appPage, electronApp }) => {
  await electronApp.evaluate(({ app: electron }, link) => {
    electron.emit('open-url', { preventDefault() {} }, link);
  }, LINK);

  const question = appPage.getByRole('alertdialog', { name: 'Install memos?' });
  await expect(question).toContainText('github.com/acme/memos');
  await expect(question).toContainText('v1.0.0');

  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toBeHidden();
  // An install would be listed here while it goes on, and say in a notice how it ended
  await app.openSettings('packs');
  await expect(appPage.getByRole('group', { name: 'Default Setup', exact: true })).toBeVisible();
  await expect(appPage.getByText(/acme\/memos|install memos/)).toHaveCount(0);
});

test("a site in the in-app browser can't read the clipboard", async ({ app, appPage, electronApp }) => {
  const { url, close } = await openSite(app, appPage, '<p>a site</p>');
  try {
    const ask = () =>
      electronApp.evaluate(async ({ webContents }, address) => {
        const page = webContents.getAllWebContents().find((contents) => contents.getURL() === address);
        return page?.executeJavaScript(`navigator.permissions.query({ name: 'clipboard-read' }).then(status => status.state)`);
      }, url);
    await expect.poll(ask).toBe('denied');
  } finally {
    await close();
  }
});
