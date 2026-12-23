import { expect, type AppDriver } from '@apackdev/testing';
import type { Page } from '@playwright/test';

interface Position {
  line: number;
  character: number;
}

/** What Monaco's JSON worker answers about a text. Monaco's own type for it leaves these out. */
interface JsonWorker {
  doValidation(uri: string): Promise<{ message: string }[]>;
  doHover(uri: string, at: Position): Promise<unknown>;
  doComplete(uri: string, at: Position): Promise<{ items: { label: string }[] } | null>;
}

/** Opens every setting as one JSON text, in Monaco: `handle` is the text's model in the window, and the worker that checks it */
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
    const model = monaco.editor.getModels().find((model) => model.getLanguageId() === 'json')!;
    const worker = async () => (await (await monaco.json.getWorker())(model.uri)) as unknown as JsonWorker;
    return { model, worker };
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
