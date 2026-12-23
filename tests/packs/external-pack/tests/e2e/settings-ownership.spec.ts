import { fileURLToPath } from 'node:url';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, expect } from '@apackdev/testing';
import { acceptedRuntime, frontendAccepted } from './_support/pack-frontend.ts';
import { openSettingsJson } from './_support/settings-json.ts';

const companion = fileURLToPath(new URL('../../../bundled-ui-pack/', import.meta.url));
test('backup import restores all settings owners and updates an open window', async ({ app, appPage, electronApp }) => {
  const backups = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-settings-restore-'));
  let second: Awaited<ReturnType<typeof electronApp.firstWindow>> | undefined;
  const toggleCompanion = () =>
    appPage.evaluate(() =>
      (window as any).applicationState.sendToSurface('host/packs', { type: 'UI.TOGGLE_ENABLED', packId: 'bundled-ui-fixture' }),
    );
  const change = async (prefix: string) => {
    const settings = await openSettingsJson(appPage, app);
    const original = await settings.text();
    const values = JSON.parse(original);
    values.app.personal.name = `${prefix} Person`;
    values.packs['e2e-fixture'].assistant.name = `${prefix} Memo assistant`;
    values.packs['bundled-ui-fixture'].assistant.name = `${prefix} Scribbles assistant`;
    values.features['e2e-fixture/memos'].listTitle = `${prefix} Memos`;
    await settings.save(JSON.stringify(values, null, 2));
    return original;
  };
  try {
    await app.ask('host/packs', { type: 'install', packSlug: companion, sourceKind: 'local' });
    await app.waitForSurface('bundled-ui-fixture/scribbles');
    const original = await change('Saved');
    const companionRuntime = await acceptedRuntime(appPage, 'bundled-ui-fixture');
    const opened = electronApp.waitForEvent('window');
    await appPage.evaluate(() => (window as any).electronAPI.surfaces.popout('host/settings', 'Settings'));
    second = await opened;
    await second.waitForLoadState('domcontentloaded');
    await second.getByTestId('settings-pages').getByRole('button', { name: 'Memos', exact: true }).click();
    const other = second.getByTestId('memos-list-title');
    await expect(other).toHaveValue('Saved Memos');
    await toggleCompanion();
    await app.openSettings('data');
    await appPage.getByRole('textbox', { name: 'Back up to', exact: true }).fill(backups);
    await appPage.getByRole('textbox', { name: 'Name', exact: true }).fill('settings');
    await appPage.getByRole('button', { name: 'Back up', exact: true }).click();
    await expect(appPage.getByText('Backed up', { exact: true })).toBeVisible();
    expect(fs.readdirSync(backups)).toEqual(['settings']);
    await change('Changed');
    await expect(other).toHaveValue('Changed Memos');
    await app.openSettings('data');
    await appPage.getByRole('textbox', { name: 'Restore from', exact: true }).fill(path.join(backups, 'settings'));
    await appPage.getByRole('button', { name: 'Restore…', exact: true }).click();
    await appPage.getByRole('alertdialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(appPage.getByText('Restored', { exact: true })).toBeVisible();
    await expect(other).toHaveValue('Saved Memos');
    const restored = JSON.parse(await (await openSettingsJson(appPage, app)).text());
    expect(restored.app.personal.name).toBe('Saved Person');
    expect(restored.packs['e2e-fixture'].assistant.name).toBe('Saved Memo assistant');
    expect(restored.packs['bundled-ui-fixture'].assistant.name).toBe('Saved Scribbles assistant');
    expect(restored.features['e2e-fixture/memos'].listTitle).toBe('Saved Memos');
    await toggleCompanion();
    await frontendAccepted(appPage, 'bundled-ui-fixture', companionRuntime);
    await app.openSettings({ kind: 'pack', packId: 'bundled-ui-fixture', groupId: 'assistant' });
    await expect(appPage.getByLabel('Scribbles assistant name', { exact: true })).toHaveValue('Saved Scribbles assistant');
    // These fixtures share an app within a worker; restore the incoming preferences for subsequent cases.
    await (await openSettingsJson(appPage, app)).save(original);
    await app.openSettings({ kind: 'pack', packId: 'e2e-fixture', groupId: 'assistant' });
    await expect(appPage.getByLabel('Fixture assistant name', { exact: true })).toHaveValue(
      JSON.parse(original).packs['e2e-fixture'].assistant.name,
    );
    await app.ask('host/packs', { type: 'uninstall', packId: 'bundled-ui-fixture' });
    await expect(appPage.getByRole('button', { name: 'Scribbles Assistant', exact: true })).toHaveCount(0);
  } finally {
    await second?.close();
    fs.rmSync(backups, { recursive: true, force: true });
  }
});

test('two external assistant groups survive independent edits, disable, reset and reinstall', async ({ app, appPage }) => {
  const install = () => app.ask('host/packs', { type: 'install', packSlug: companion, sourceKind: 'local' });
  await install();
  await app.waitForSurface('bundled-ui-fixture/scribbles');
  const select = (packId: string) => app.openSettings({ kind: 'pack', packId, groupId: 'assistant' });
  const memo = appPage.getByLabel('Fixture assistant name', { exact: true });
  const scribbles = appPage.getByLabel('Scribbles assistant name', { exact: true });
  await select('e2e-fixture');
  await expect(memo).toHaveValue('Memo helper');
  await memo.fill('Morgan');
  await memo.blur();
  await expect(appPage.getByText('Saved', { exact: true })).toBeVisible();
  await select('bundled-ui-fixture');
  await expect(scribbles).toHaveValue('Scribbles helper');
  await scribbles.fill('Sydney');
  await scribbles.blur();
  await expect(appPage.getByText('Saved', { exact: true })).toBeVisible();

  const toggle = (packId: string) =>
    appPage.evaluate(
      (packId) => (window as any).applicationState.sendToSurface('host/packs', { type: 'UI.TOGGLE_ENABLED', packId }),
      packId,
    );
  for (const owner of ['e2e-fixture', 'bundled-ui-fixture']) {
    await select(owner);
    const runtime = await acceptedRuntime(appPage, owner);
    await toggle(owner);
    // Its own form is gone with its code. What it declares is drawn in its place
    await expect(appPage.getByLabel('Name', { exact: true })).toHaveValue(owner === 'e2e-fixture' ? 'Morgan' : 'Sydney');
    await expect(
      appPage.getByRole('heading', { name: owner === 'e2e-fixture' ? 'Fixture Assistant' : 'Scribbles Assistant', exact: true }),
    ).toBeVisible();
    await select(owner === 'e2e-fixture' ? 'bundled-ui-fixture' : 'e2e-fixture');
    await expect(owner === 'e2e-fixture' ? scribbles : memo).toHaveValue(owner === 'e2e-fixture' ? 'Sydney' : 'Morgan');
    await toggle(owner);
    await frontendAccepted(appPage, owner, runtime);
    await select(owner);
    await expect(owner === 'e2e-fixture' ? memo : scribbles).toHaveValue(owner === 'e2e-fixture' ? 'Morgan' : 'Sydney');
  }

  await select('bundled-ui-fixture');
  await appPage.getByRole('button', { name: 'Reset to defaults' }).click();
  await appPage.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(scribbles).toHaveValue('Scribbles helper');
  await select('e2e-fixture');
  await expect(memo).toHaveValue('Morgan');
  await select('bundled-ui-fixture');
  await scribbles.fill('Restored Sydney');
  await scribbles.blur();
  await expect(appPage.getByText('Saved', { exact: true })).toBeVisible();
  await app.ask('host/packs', { type: 'uninstall', packId: 'bundled-ui-fixture' });
  await expect(appPage.getByRole('button', { name: 'Scribbles Assistant', exact: true })).toHaveCount(0);
  await install();
  await app.waitForSurface('bundled-ui-fixture/scribbles');
  await select('bundled-ui-fixture');
  await expect(scribbles).toHaveValue('Restored Sydney');
  await select('e2e-fixture');
  await expect(memo).toHaveValue('Morgan');
});
