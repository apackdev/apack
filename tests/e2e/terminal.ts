// A terminal in the Code surface, for a spec to type into
import type { Page } from '@playwright/test';
import { expect } from '@apackdev/tools/testing';

export const CODE = 'default-setup/code';

export type DrivenWindow = {
  applicationState: { send(event: Record<string, unknown>): void };
};

/** The text on a terminal's screen, a row a line, as the view publishes it for whatever reads a page */
export const screen = (appPage: Page, terminalId: string): Promise<string> =>
  appPage
    .locator(`[data-apack-terminal="${terminalId}"] [data-terminal-text] > div`)
    .allTextContents()
    .then((rows) => rows.join('\n'));

/** Opens a terminal in the panel and answers its id once a view of it is on the page */
export async function openTerminal(appPage: Page): Promise<string> {
  const drawn = appPage.locator('[data-apack-terminal]');
  const ids = (): Promise<string[]> => drawn.evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.apackTerminal!));
  // The app outlives a test, so a terminal an earlier one opened may still be drawn
  const before = await ids();
  await appPage.evaluate((code) => {
    (window as unknown as DrivenWindow).applicationState.send({
      type: 'SEND_TO_SURFACE',
      surface: code,
      events: [{ type: 'terminal.CREATE' }],
    });
  }, CODE);
  let opened: string | undefined;
  await expect.poll(async () => (opened = (await ids()).find((id) => !before.includes(id)))).toBeTruthy();
  // Drawn: the view says which frame it has painted once it has painted one
  await expect(appPage.locator(`[data-apack-terminal="${opened!}"][data-terminal-drawn]`)).toBeVisible();
  return opened!;
}

/** Types into the terminal the way a person does: with the keyboard, into the view */
export async function type(appPage: Page, terminalId: string, text: string): Promise<void> {
  await appPage.locator(`[data-apack-terminal="${terminalId}"] textarea`).focus();
  await appPage.keyboard.type(text);
}
