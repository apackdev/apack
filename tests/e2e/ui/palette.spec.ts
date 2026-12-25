// The palette with what only the real app puts beside it: a code editor, which has keys of its own, and a page of the
// in-app browser, which has the keyboard to itself while it has it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';
import { openSite } from '../site-in-browser.ts';
import { CODE } from '../terminal.ts';

const NAME = 'Search everything';

const fieldOf = (page: Page) => page.getByRole('combobox', { name: NAME });

/** What this window knows was chosen in the palette */
const usesOf = (page: Page) => () => page.evaluate(() => Object.keys((window as any).applicationState.read().data.uses));

test('goes to a surface by its name, and lists what was chosen before first', async ({ app, appPage }) => {
  const field = fieldOf(appPage);
  const first = appPage.getByRole('option').first();
  const openSurface = async () => (await app.getContext()).activeSurfaceId;

  await app.navigate('default-setup/pages');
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

  // The backend counts what was chosen. What it counts while the palette is open is listed first, but isn't selected
  await expect.poll(usesOf(appPage)).toEqual(expect.arrayContaining(['host/settings', 'host/developer']));
  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(first).toHaveAccessibleName('Go to Settings');
  await appPage.keyboard.press('Enter');
  await expect.poll(openSurface).toBe('host/settings');
});

test('finds a page of Settings, and opens it', async ({ app, appPage }) => {
  await app.navigate('default-setup/pages');
  await appPage.keyboard.press('ControlOrMeta+k');
  await expect(fieldOf(appPage)).toBeFocused();
  await appPage.keyboard.type('packs');
  await expect(appPage.getByRole('option').first()).toHaveAccessibleName(/^Installed packs,/);
  await appPage.keyboard.press('Enter');
  await expect(appPage.locator('[data-settings-page="packs"]')).toBeVisible();
});

test('goes to a file of the folder that is open in Code, by the keys that are for files alone', async ({ app, appPage }) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-go-to-file-')));
  try {
    fs.mkdirSync(path.join(folder, 'src'));
    for (const name of ['the-window-frame.ts', 'the-window-title.ts']) fs.writeFileSync(path.join(folder, 'src', name), 'export {};\n');
    await app.navigate(CODE);
    await app.send(CODE, { type: 'SET_BASE_DIRECTORY', path: folder });

    await appPage.keyboard.press('ControlOrMeta+p');
    await expect(fieldOf(appPage)).toHaveAttribute('placeholder', 'Search');
    await appPage.keyboard.type('src title');
    const found = appPage.getByRole('option');
    await expect(found).toHaveCount(1);
    await expect(found).toHaveAccessibleName('the-window-title.ts, src');
    await appPage.keyboard.press('Enter');
    await expect(appPage.getByRole('tab', { name: 'the-window-title.ts' })).toBeVisible();

    // Before anything is typed what was opened last comes first, and the other one would by its name
    await appPage.keyboard.press('ControlOrMeta+p');
    await expect(found).toHaveCount(2);
    await expect(found.first()).toHaveAccessibleName('the-window-title.ts, src');
    await appPage.keyboard.press('Escape');
    await expect(fieldOf(appPage)).toBeHidden();
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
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
  const { url, close } = await openSite(app, appPage, '<title>A site</title><p>a site</p>');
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
    await close();
  }
});
