import { fileURLToPath } from 'node:url';
import { test, expect } from '@apackdev/tools/testing';

const NAME = 'Default Setup';
const SHIPPED = fileURLToPath(new URL('../../../../../packages/default-setup/', import.meta.url));

test('a pack that comes with the app can be turned off, removed, replaced and restored', async ({ app, appPage }) => {
  await app.openSettings('packs');
  const pack = appPage.getByRole('group', { name: NAME, exact: true });
  const what = pack.getByRole('button', { name: `Actions for ${NAME}` });
  const choose = async (action: string) => {
    await what.click();
    await appPage.getByRole('menuitem', { name: action }).click();
  };

  // How it is moved to another version says whose it is
  await pack.getByRole('button', { name: NAME, exact: true }).click();
  await expect(pack.getByText('With apack', { exact: true })).toBeVisible();
  const isOn = pack.getByRole('switch', { name: NAME });
  await expect(isOn).toBeChecked();
  await isOn.click();
  await expect(isOn).not.toBeChecked();

  await choose('Remove…');
  await appPage
    .getByRole('alertdialog', { name: `Remove ${NAME}?` })
    .getByRole('button', { name: 'Remove' })
    .click();
  await expect(appPage.getByRole('region', { name: 'Not installed' }).getByRole('group', { name: NAME })).toBeVisible();
  // The app's own settings need no pack
  await app.openSettings('application');
  await expect(appPage.getByRole('heading', { name: 'Application' })).toBeVisible();
  await app.openSettings('packs');

  // The same verified bytes can be deliberately user-owned; ownership is never inferred by equality.
  await choose('Replace with your own…');
  const replacing = appPage.getByRole('dialog', { name: `Replace ${NAME}` });
  await replacing.getByRole('textbox', { name: 'Source' }).fill(SHIPPED);
  await replacing.getByRole('button', { name: 'Replace' }).click();
  await app.waitForSurface('default-setup/threads');
  await expect(replacing).toBeHidden();
  await pack.getByRole('button', { name: NAME, exact: true }).click();
  await expect(pack.getByText('Manually', { exact: true })).toBeVisible();
  await expect(isOn).toBeChecked();

  await choose('Restore the built-in version…');
  await appPage
    .getByRole('alertdialog', { name: `Restore the built-in version of ${NAME}?` })
    .getByRole('button', { name: 'Restore' })
    .click();
  await expect(pack.getByText('With apack', { exact: true })).toBeVisible();
  await expect(isOn).toBeChecked();
  await app.waitForSurface('default-setup/threads');
});
