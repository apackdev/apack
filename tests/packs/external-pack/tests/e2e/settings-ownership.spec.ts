import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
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
  const backupResult = () =>
    appPage.evaluate(() => (window as any).applicationState.readSurface('default-setup/database').data.backupResult);
  try {
    await app.ask('host/packs', { type: 'install', packSlug: companion, sourceKind: 'local' });
    await app.waitForSurface('bundled-ui-fixture/scribbles');
    const original = await change('Saved');
    const companionRuntime = await acceptedRuntime(appPage, 'bundled-ui-fixture');
    const opened = electronApp.waitForEvent('window');
    await appPage.evaluate(() => (window as any).electronAPI.surfaces.popout('host/settings', 'Settings'));
    second = await opened;
    await second.waitForLoadState('domcontentloaded');
    await second.getByRole('button', { name: 'Features', exact: true }).click();
    await second.getByText('e2e-fixture/memos', { exact: true }).click();
    const other = second.getByTestId('memos-list-title');
    await expect(other).toHaveValue('Saved Memos');
    await toggleCompanion();
    await app.navigate('default-setup/database');
    await appPage.evaluate((targetPath) => {
      // Through the shell's door, as a click is: a delivery names the surface, so the export it asks for is answered to it
      (window as any).applicationState.send({
        type: 'SEND_TO_SURFACE',
        surface: 'default-setup/database',
        events: [{ type: 'VIEW_BACKUP' }, { type: 'BACKUP.EXPORT', path: targetPath, name: 'settings', databases: ['lmdb'] }],
      });
    }, backups);
    try {
      await expect.poll(backupResult).toEqual({ operation: 'export' });
    } catch (error) {
      const state = await appPage.evaluate(() => {
        const snapshot = (window as any).applicationState.readSurface('default-setup/database');
        return { state: snapshot?.at, exporting: snapshot?.data.exporting, backupResult: snapshot?.data.backupResult };
      });
      const files: Record<string, number> = {};
      for (const file of fs.readdirSync(backups, { recursive: true })) {
        const stat = fs.statSync(path.join(backups, String(file)));
        if (stat.isFile()) files[String(file)] = stat.size;
      }
      const diagnostic = test.info().outputPath('backup-export-stall.json');
      fs.writeFileSync(diagnostic, JSON.stringify({ state, files }, null, 2));
      await test.info().attach('backup-export-stall', { contentType: 'application/json', path: diagnostic });
      if (process.env.DEBUG_E2E === 'sample' && process.platform === 'darwin') {
        try {
          const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'));
          const { appDir } = resolveAppEnvironment({ env: 'test', userDataDir });
          const { pid } = JSON.parse(fs.readFileSync(path.join(appDir, 'api-runtime.json'), 'utf8'));
          const parent = Number(execFileSync('/bin/ps', ['-p', String(pid), '-o', 'ppid='], { encoding: 'utf8' }));
          if (parent !== electronApp.process().pid) throw new Error('The recorded API is not this fixture’s child');
          const sample = test.info().outputPath('backup-api.sample.txt');
          execFileSync('/usr/bin/sample', [String(pid), '2', '-file', sample], { timeout: 10_000 });
          await test.info().attach('backup-api-sample', { contentType: 'text/plain', path: sample });
        } catch (sampleError) {
          console.log('[backup diagnostic] sampling failed', String(sampleError));
        }
      }
      throw error;
    }
    const entries = fs.readdirSync(backups);
    expect(entries).toHaveLength(1);
    const backup = path.join(backups, entries[0]);
    await change('Changed');
    await expect(other).toHaveValue('Changed Memos');
    await app.navigate('default-setup/database');
    await appPage.evaluate((backupPath) => {
      (window as any).applicationState.send({
        type: 'SEND_TO_SURFACE',
        surface: 'default-setup/database',
        events: [{ type: 'VIEW_BACKUP' }, { type: 'BACKUP.IMPORT', path: backupPath }],
      });
    }, backup);
    // Exactly this shape: an import that succeeded carries its message and no error at all
    await expect.poll(backupResult).toEqual({ operation: 'import', message: expect.stringContaining('restart the brain manually') });
    await expect(other).toHaveValue('Saved Memos');
    const restored = JSON.parse(await (await openSettingsJson(appPage, app)).text());
    expect(restored.app.personal.name).toBe('Saved Person');
    expect(restored.packs['e2e-fixture'].assistant.name).toBe('Saved Memo assistant');
    expect(restored.packs['bundled-ui-fixture'].assistant.name).toBe('Saved Scribbles assistant');
    expect(restored.features['e2e-fixture/memos'].listTitle).toBe('Saved Memos');
    await toggleCompanion();
    await frontendAccepted(appPage, 'bundled-ui-fixture', companionRuntime);
    await appPage.locator('[data-onboarding-id="settings-packs-tab"]').click();
    await appPage.getByText('bundled-ui-fixture/assistant', { exact: true }).click();
    await expect(appPage.getByLabel('Scribbles assistant name', { exact: true })).toHaveValue('Saved Scribbles assistant');
    // These fixtures share an app within a worker; restore the incoming preferences for subsequent cases.
    await (await openSettingsJson(appPage, app)).save(original);
    await appPage.locator('[data-onboarding-id="settings-packs-tab"]').click();
    await appPage.getByText('e2e-fixture/assistant', { exact: true }).click();
    await expect(appPage.getByLabel('Fixture assistant name', { exact: true })).toHaveValue(
      JSON.parse(original).packs['e2e-fixture'].assistant.name,
    );
    await app.ask('host/packs', { type: 'uninstall', packId: 'bundled-ui-fixture' });
    await expect(appPage.getByText('bundled-ui-fixture/assistant', { exact: true })).toHaveCount(0);
  } finally {
    await second?.close();
    fs.rmSync(backups, { recursive: true, force: true });
  }
});

test('two external assistant groups survive independent edits, disable, reset and reinstall', async ({ app, appPage }) => {
  const install = () => app.ask('host/packs', { type: 'install', packSlug: companion, sourceKind: 'local' });
  await install();
  await app.waitForSurface('bundled-ui-fixture/scribbles');
  await app.navigate('host/settings');
  await appPage.locator('[data-onboarding-id="settings-packs-tab"]').click();
  const select = (owner: string) => appPage.getByText(`${owner}/assistant`, { exact: true }).click();
  const memo = appPage.getByLabel('Fixture assistant name', { exact: true });
  const scribbles = appPage.getByLabel('Scribbles assistant name', { exact: true });
  await select('e2e-fixture');
  await expect(memo).toHaveValue('Memo helper');
  await memo.fill('Morgan');
  await memo.blur();
  await expect(appPage.getByText('Settings saved', { exact: true })).toBeVisible();
  await select('bundled-ui-fixture');
  await expect(scribbles).toHaveValue('Scribbles helper');
  await scribbles.fill('Sydney');
  await scribbles.blur();
  await expect(appPage.getByText('Settings saved', { exact: true })).toBeVisible();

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
    await expect(appPage.getByText(`${owner}/assistant`, { exact: true })).toBeVisible();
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
  await expect(appPage.getByText('Settings saved', { exact: true })).toBeVisible();
  await app.ask('host/packs', { type: 'uninstall', packId: 'bundled-ui-fixture' });
  await expect(appPage.getByText('bundled-ui-fixture/assistant', { exact: true })).toHaveCount(0);
  await install();
  await app.waitForSurface('bundled-ui-fixture/scribbles');
  await select('bundled-ui-fixture');
  await expect(scribbles).toHaveValue('Restored Sydney');
  await select('e2e-fixture');
  await expect(memo).toHaveValue('Morgan');
});
