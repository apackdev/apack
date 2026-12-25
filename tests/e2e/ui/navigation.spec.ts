import { test, expect } from '@apackdev/tools/testing';

// Every surface renders as part of itself (useSurface() in its components), its settings included, which the settings
// surface renders for each surface in turn: a component that reaches for a surface it isn't rendered in fails here
test("opens every surface, and every surface's settings, without a renderer error", async ({ app, appPage }) => {
  const errors: string[] = [];
  appPage.on('pageerror', (error) => errors.push(error.message));
  appPage.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await app.waitForSurface('default-setup/threads');
  const { surfaceIds, activeSurfaceId: first } = await app.getContext();
  expect(surfaceIds.length).toBeGreaterThan(5);

  for (const surfaceId of surfaceIds) {
    await app.navigate(surfaceId);
    expect((await app.getContext()).activeSurfaceId).toBe(surfaceId);
  }

  await app.navigate('host/settings');
  const features = appPage.getByTestId('settings-pages').getByRole('group', { name: 'Features' });
  // The row of each, and not what stands beside it
  const pages = features.locator('.group > button');
  await expect.poll(() => pages.count()).toBeGreaterThan(5);
  for (const page of await pages.all()) {
    await page.click();
    await expect(page).toHaveAttribute('aria-current', 'true');
    await expect(appPage.getByRole('heading', { level: 2, name: (await page.textContent())!.trim(), exact: true })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Reset to defaults' })).toBeVisible();
  }

  await app.navigate(first);
  expect(errors).toEqual([]);
});

test('an open feature form follows its settings being reset', async ({ app, appPage }) => {
  await app.waitForSurface('default-setup/code');
  await app.openSettings({ kind: 'feature', featureRef: 'default-setup/terminal' });
  const restoreTerminals = appPage.getByRole('switch', { name: 'Restore terminals on startup' });
  await expect(restoreTerminals).toBeChecked();
  await restoreTerminals.uncheck();
  await expect(appPage.getByText('Saved', { exact: true })).toBeVisible();
  await appPage.getByRole('button', { name: 'Reset to defaults' }).click();
  await appPage.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(restoreTerminals).toBeChecked();
});
