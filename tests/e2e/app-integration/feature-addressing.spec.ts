// Pack code names a feature (`'code'`, `'default-setup/pages'`) and the app addresses it (`default-setup/code`).
// Each case here is a path where a name has to become an address. Where one doesn't, the app goes on running with the
// click or the setting silently lost, and nothing below the running app catches that: these are the tests.
import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';

/** Records the event types a surface receives from here on */
async function recordEvents(page: Page, surfaceId: string): Promise<() => Promise<string[]>> {
  await page.evaluate((id) => {
    const win = window as any;
    win.__addressingEvents = [];
    win.applicationState.onEvent(({ to, event }: { to: string; event: { type: string } }) => {
      if (to === id) win.__addressingEvents.push(event.type);
    });
  }, surfaceId);
  return () => page.evaluate(() => [...(window as any).__addressingEvents] as string[]);
}

// The settings system tells the feature's system and surface; the harness specs see the system half
test("a surface setting changed in Settings reaches the feature's surface, once", async ({ app, appPage }) => {
  await app.waitForSurface('default-setup/code');
  await app.openSettings({ kind: 'feature', featureRef: 'default-setup/code' });
  const richMarkdown = appPage.getByRole('switch', { name: 'Use the rich text editor for Markdown files' });
  await expect(richMarkdown).toBeChecked();
  const events = await recordEvents(appPage, 'default-setup/code');
  await richMarkdown.uncheck();
  await expect.poll(async () => (await events()).filter((type) => type === 'FEATURE_SETTINGS_UPDATED').length).toBe(1);
  await appPage.waitForTimeout(300);
  expect((await events()).filter((type) => type === 'FEATURE_SETTINGS_UPDATED')).toHaveLength(1);
});

test('a surface setting changed in Settings is what its canvas reads', async ({ app, appPage }) => {
  await app.waitForSurface('default-setup/code');
  await app.openSettings({ kind: 'feature', featureRef: 'default-setup/code' });
  const terminals = appPage.getByLabel('Maximum number of terminals', { exact: true });
  const before = await terminals.inputValue();
  await terminals.fill('7');
  await terminals.press('Enter');
  // The accepted value, as the receiving feature has it
  const stored = () =>
    appPage.evaluate(() => (window as any).applicationState.readSurface('default-setup/code').data.settings.maxTerminals);
  await expect.poll(stored).toBe(7);
  await app.navigate('default-setup/code');
  await app.navigate('host/settings');
  await expect(terminals).toHaveValue('7');
  await terminals.fill(before);
  await terminals.press('Enter');
  await expect.poll(stored).toBe(Number(before));
});

// Opening a surface by the name a pack's code gives it is a case of the fixture pack's own specs (memos' `shell.spec.ts`).
// This keeps what only the running app shows: a menu of the toolbar opens Settings and has it show that feature's page
test("a feature's settings open from its place in the toolbar", async ({ app, appPage }) => {
  await app.navigate('default-setup/pages');
  await appPage.getByRole('navigation').getByRole('button', { name: 'Code', exact: true }).click({ button: 'right' });
  await appPage.getByRole('menuitem', { name: 'Code settings', exact: true }).click();

  await expect.poll(() => appPage.evaluate(() => (window as any).applicationState.read().data.activeSurfaceId)).toBe('host/settings');
  await expect(appPage.locator('[data-settings-page="features/default-setup/code"]')).toBeVisible();
});
