import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';

async function popOut(appPage: Page, electronApp: ElectronApplication, surface: string): Promise<Page> {
  const opened = electronApp.waitForEvent('window');
  await appPage.evaluate((ref) => (window as any).electronAPI.surfaces.popout(ref), surface);
  return opened;
}

// A surface popped out into its own window: main accepts the surface's ref as its id, and the popout renders the
// surface's canvas as part of that surface (useSurface() in its components)
test('pops a built-in surface out into its own window, which renders it', async ({ appPage, electronApp }) => {
  const popout = await popOut(appPage, electronApp, 'default-setup/pages');

  const errors: string[] = [];
  popout.on('pageerror', (error) => errors.push(error.message));
  popout.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  expect(new URL(popout.url()).searchParams.get('surfaceId')).toBe('default-setup/pages');
  await popout.waitForLoadState('domcontentloaded');
  await expect(popout.getByTestId('page-canvas')).toBeVisible();
  await expect(popout).toHaveTitle('Pages — apack');
  await expect(popout.getByRole('main', { name: 'Pages', exact: true })).toBeVisible();
  expect(await popout.evaluate(() => (window as any).__errorPageShown ?? false)).toBe(false);
  expect(errors).toEqual([]);
  // The tests after this one share the app, and a second window with a shell in it is not theirs
  await popout.close();
});

// Cmd+W, which is Ctrl+W off a Mac, is a surface's before it is the window's: only the surface knows whether it has
// something of its own to close
test.describe('the key that closes a window', () => {
  const surfaceData = (popout: Page, surface: string) =>
    popout.evaluate((ref) => (window as any).applicationState?.readSurface(ref)?.data, surface);

  /** Presses it once for each tab the popout has, which leaves the popout there, and once more, which doesn't */
  async function closeByKey(popout: Page, tabs: () => Promise<number>): Promise<void> {
    for (let left = (await tabs()) - 1; left >= 0; left--) {
      await popout.keyboard.press('ControlOrMeta+w');
      await expect.poll(tabs).toBe(left);
    }
    const closed = popout.waitForEvent('close');
    // The window goes while the key is still down, which Playwright takes for a press that failed
    await popout.keyboard.press('ControlOrMeta+w').catch(() => {});
    await closed;
  }

  test('closes the files open in Code first', async ({ appPage, electronApp }, testInfo) => {
    const file = testInfo.outputPath('open-in-a-popout.txt');
    fs.writeFileSync(file, 'one line\n');
    const popout = await popOut(appPage, electronApp, 'default-setup/code');
    const code = () => surfaceData(popout, 'default-setup/code');
    const tellCode = (event: { type: string; path: string }) =>
      popout.evaluate((sent) => (window as any).applicationState.sendToSurface('default-setup/code', sent), event);
    await expect.poll(async () => Boolean(await code())).toBe(true);
    await tellCode({ type: 'explorer.SET_BASE_DIRECTORY', path: path.dirname(file) });
    await expect.poll(async () => (await code()).baseDirectory).toBe(path.dirname(file));
    await tellCode({ type: 'OPEN_FILE', path: file });
    await popout.locator('.monaco-editor .view-lines').first().click();
    await expect(popout.getByRole('tab', { selected: true })).toHaveAccessibleName(path.basename(file));
    await closeByKey(popout, async () => (await code()).tabs.tabs.length);
  });

  test('closes the tabs of the browser first, with the keyboard in its address', async ({ appPage, electronApp }) => {
    const popout = await popOut(appPage, electronApp, 'default-setup/browser');
    const tabs = async () => (await surfaceData(popout, 'default-setup/browser'))?.tabs?.length ?? 0;
    await expect.poll(tabs).toBeGreaterThan(0);
    await popout.getByLabel('Address', { exact: true }).click();
    await closeByKey(popout, tabs);
  });
});

// Playwright gives its keys to the page, where macOS asks the menu bar first
test('no item of the app menu takes the key that closes a window', async ({ electronApp }) => {
  const keys = await electronApp.evaluate(({ Menu }) => {
    const keysOf = (menu: Electron.Menu | null | undefined): string[] =>
      (menu?.items ?? []).flatMap((item) => [item.accelerator ?? (item as any).getDefaultRoleAccelerator() ?? '', ...keysOf(item.submenu)]);
    return keysOf(Menu.getApplicationMenu()).filter(Boolean);
  });
  // The roles name their own keys, so they are read as well as the ones the app gives
  expect(keys).toEqual(expect.arrayContaining([expect.stringMatching(/^Control\+0$|\+M$/)]));
  expect(keys.filter((key) => /\+W$/i.test(key))).toEqual([]);
});
