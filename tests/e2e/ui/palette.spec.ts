// The palette with what only the real app puts beside it: a code editor, which has keys of its own, and a page of the
// in-app browser, which has the keyboard to itself while it has it.
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/testing';

const BROWSER = 'default-setup/browser';
const NAME = 'Search everything';

const fieldOf = (page: Page) => page.getByRole('combobox', { name: NAME });

test('goes to a surface by its name, and lists what was chosen before first', async ({ app, appPage }) => {
  const field = fieldOf(appPage);
  const first = appPage.getByRole('option').first();
  const openSurface = async () => (await app.getContext()).activeSurfaceId;

  await app.navigate('default-setup/notes');
  await appPage.getByRole('button', { name: NAME }).click();
  await expect(field).toBeFocused();
  await appPage.keyboard.type('settings');
  await expect(first).toHaveAccessibleName('Go to Settings');
  await appPage.keyboard.press('Enter');
  await expect.poll(openSurface).toBe('host/settings');
  await expect(field).toBeHidden();

  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(field).toBeFocused();
  await appPage.keyboard.type('developer');
  await expect(first).toHaveAccessibleName('Go to Developer');
  await appPage.keyboard.press('Enter');
  await expect.poll(openSurface).toBe('host/developer');

  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(first).toHaveAccessibleName('Go to Settings');
  await appPage.keyboard.press('Enter');
  await expect.poll(openSurface).toBe('host/settings');
});

test('finds a page of Settings, and opens it', async ({ app, appPage }) => {
  await app.navigate('default-setup/notes');
  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(fieldOf(appPage)).toBeFocused();
  await appPage.keyboard.type('packs');
  await expect(appPage.getByRole('option').first()).toHaveAccessibleName(/^Installed packs,/);
  await appPage.keyboard.press('Enter');
  await expect(appPage.locator('[data-settings-page="packs"]')).toBeVisible();
});

test('opens from a code editor, which then goes on with its own keys', async ({ app, appPage }) => {
  await app.navigate('host/developer');
  await appPage.getByRole('radio', { name: 'Query', exact: true }).check();
  const editor = appPage.getByRole('textbox', { name: /^Query/ });
  await editor.focus();
  await appPage.keyboard.press('ControlOrMeta+a');
  await appPage.keyboard.insertText('1');

  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(fieldOf(appPage)).toBeFocused();
  await appPage.keyboard.press('Escape');
  await expect(editor).toBeFocused();
  // Monaco has shortcuts of two steps that begin with these keys: one of them would be waiting for the next key now
  await appPage.keyboard.press('2');
  await expect(appPage.locator('.editor-frame .view-lines').first()).toHaveText('12');
});

test('opens over a page of the in-app browser, and leaves it as it was', async ({ app, appPage, electronApp }) => {
  const site = http.createServer((_request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<title>A site</title><p>a site</p>');
  });
  await new Promise<void>((resolve) => {
    site.listen(0, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  const opened = await app.ask(BROWSER, { type: 'open', window: 'main', url });
  if (!opened.ok) throw new Error(opened.failure.message);
  try {
    /** Whether the site is drawn, which it is over all that the window draws itself */
    const isDrawn = () =>
      electronApp.evaluate(
        ({ BrowserWindow }, address) =>
          BrowserWindow.getAllWindows()
            .flatMap((window) => window.contentView.children as Electron.WebContentsView[])
            .some((view) => view.webContents?.getURL() === address && view.getVisible()),
        url,
      );
    await app.navigate(BROWSER);
    await expect.poll(isDrawn).toBe(true);

    await electronApp.evaluate(({ webContents }, address) => {
      const page = webContents.getAllWebContents().find((contents) => contents.getURL() === address)!;
      const modifiers: ('meta' | 'control')[] = [process.platform === 'darwin' ? 'meta' : 'control'];
      for (const type of ['keyDown', 'keyUp'] as const) page.sendInputEvent({ type, keyCode: 'k', modifiers });
    }, url);
    await expect(fieldOf(appPage)).toBeFocused();
    expect(await isDrawn()).toBe(false);

    await appPage.keyboard.press('Escape');
    await expect(fieldOf(appPage)).toBeHidden();
    await expect.poll(isDrawn).toBe(true);
  } finally {
    await app.ask(BROWSER, { type: 'close', ids: [opened.value] });
    await new Promise((resolve) => {
      site.close(resolve);
      site.closeAllConnections();
    });
  }
});
