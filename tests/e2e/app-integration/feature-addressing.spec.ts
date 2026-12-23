// Pack code names a feature (`'code'`, `'default-setup/logs'`) and the app addresses it (`default-setup/code`).
// Each case here is a path where a name had to become an address and, when it didn't, the app went on running
// with the click or the setting silently lost. Nothing below the running app catches that: these are the tests.
import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/testing';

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

// Settings → Providers shows the code surface's CLI path overrides, read from the settings by the surface's name
test('a surface setting changed in Settings is what its canvas reads', async ({ app, appPage }) => {
  const override = `/e2e/addressing/${Date.now()}/claude`;
  await app.waitForSurface('default-setup/code');
  await app.openSettings('providers');
  const claude = appPage.getByLabel('Claude Code CLI', { exact: true });
  await claude.fill(override);
  // The accepted value, as the receiving feature has it
  await expect
    .poll(() =>
      appPage.evaluate(() => (window as any).applicationState.readSurface('default-setup/code').data.settings.cliPaths?.['claude-code']),
    )
    .toBe(override);
  await app.navigate('default-setup/code');
  await app.navigate('host/settings');
  await expect(claude).toHaveValue(override);
});

// default-setup's link-navigation unit spec covers the navigation itself on the harness's shell; this case keeps what
// only the running app shows: the Logs canvas renders the link once a source is excluded, and clicking it navigates
test('a link to another surface opens it and hands it the events', async ({ app, appPage }) => {
  // The Logs toolbar shows the link once a source is excluded; it opens Settings on the Logs surface
  await app.waitForSurface('default-setup/logs');
  await app.openSettings({ kind: 'feature', featureRef: 'default-setup/logs' });
  const pattern = appPage.getByPlaceholder('Add pattern, e.g. debug.*');
  await pattern.fill('e2e-excluded');
  await pattern.press('Enter');
  await expect(appPage.getByText('Saved', { exact: true })).toBeVisible();
  await app.navigate('default-setup/logs');
  await appPage.getByTitle('Click to manage excluded sources').click();

  await expect.poll(() => appPage.evaluate(() => (window as any).applicationState.read().data.activeSurfaceId)).toBe('host/settings');
  await expect(appPage.locator('[data-settings-page="features/default-setup/logs"]')).toBeVisible();
});
