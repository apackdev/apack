// What needs the person, in the real app: it is listed in the window's frame whatever surface is open, its key goes to it,
// and it is gone once whoever waited goes on.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '@apackdev/tools/testing';
import { PAGES } from '../pages-window.ts';
import { CODE, openTerminal, screen, type } from '../terminal.ts';

/** The list's button, which says how much waits before it is opened */
const buttonIn = (page: Page) => page.getByRole('button', { name: /^Needs you: / });

test('a program in a terminal that waits is listed until it goes on, and its key goes there', async ({ app, appPage }) => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-attention-')));
  try {
    await app.navigate(CODE);
    await app.send(CODE, { type: 'SET_BASE_DIRECTORY', path: folder, fromUserNavigation: false });
    const terminalId = await openTerminal(appPage);
    const status = (state: string) => `printf '\\033]7501;state=${state}\\033\\\\'`;
    await type(appPage, terminalId, `${status('blocked:kind=permission')}; read; ${status('working')}; echo went$((1+1))on\n`);
    await expect(buttonIn(appPage)).toHaveAccessibleName('Needs you: 1 waiting');

    await app.navigate(PAGES);
    await buttonIn(appPage).click();
    const item = appPage.getByRole('dialog').getByRole('button', { name: path.basename(folder) });
    await expect(item).toHaveAccessibleName(/permission/i);
    await appPage.keyboard.press('Escape');
    await expect(item).toBeHidden();

    // From the middle of a message too, whose text has a use for most keys with U
    await appPage.getByRole('textbox', { name: 'Message the agent' }).focus();
    await appPage.keyboard.press('ControlOrMeta+Shift+u');
    await expect.poll(async () => (await app.getContext()).activeSurfaceId).toBe(CODE);
    // Going there answers nothing: it waits for as long as the program does
    await expect(buttonIn(appPage)).toHaveAccessibleName('Needs you: 1 waiting');
    // What it asks for is typed with no click on the way
    await expect(appPage.locator(`[data-apack-terminal="${terminalId}"] textarea`)).toBeFocused();
    await appPage.keyboard.press('Enter');
    await expect.poll(() => screen(appPage, terminalId)).toContain('went2on');
    await expect(buttonIn(appPage)).toHaveAccessibleName('Needs you: nothing');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
