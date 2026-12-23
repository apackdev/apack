import { expect, type AppDriver } from '@apackdev/testing';
import type { Page } from '@playwright/test';

/** Opens every setting as one JSON text, in Monaco: `handle` is Monaco in the window, and the text's model there */
export async function openSettingsJson(page: Page, app: AppDriver) {
  await app.navigate('host/settings');
  await page.evaluate(() => {
    const app = (window as any).applicationState;
    app.sendToSurface('host/settings', { type: 'TAB.SELECT', tab: 'general' });
    app.sendToSurface('host/settings', { type: 'GENERAL_NAV.SELECT', item: 'json' });
  });
  await expect(page.getByRole('heading', { name: 'Settings JSON', exact: true })).toBeVisible();
  await expect(page.locator('.monaco-editor')).toBeVisible();
  const handle = await page.evaluateHandle(async () => {
    const monaco = await (await import('@apackdev/ui/monaco/load')).loadMonaco();
    return { monaco, model: monaco.editor.getModels().find((model) => model.getLanguageId() === 'json')! };
  });
  return {
    handle,
    text: () => handle.evaluate(({ model }) => model.getValue()),
    async save(text: string) {
      await handle.evaluate(({ model }, text) => model.setValue(text), text);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    },
  };
}
