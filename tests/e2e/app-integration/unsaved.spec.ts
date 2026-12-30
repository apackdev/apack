// What a person typed and didn't save, over the end of the app and of a window. Nobody is asked to save first, so all of it
// has to be there the next time: this has the real windows close and the real files read again. What each form does with its
// draft is in the unit specs.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { createAppDriver, launchApp, removeDataDir, waitForAppReady, type LaunchedApp } from '@apackdev/tools/testing';

const CODE = 'default-setup/code';
const SCRIPTS = 'default-setup/scripts';
const THREADS = 'default-setup/threads';

let folder: string;
let app: LaunchedApp | undefined;
const dataDir = () => path.join(folder, 'data');
const work = () => path.join(folder, 'work');
/** The files that the app keeps what isn't saved in */
const kept = () => {
  const drafts = path.join(dataDir(), 'apack', 'drafts');
  return fs.existsSync(drafts) ? fs.readdirSync(drafts) : [];
};

test.beforeEach(() => {
  // Each close is bounded by the app's work rather than this clock (`launchApp`'s, which is `closeApp`)
  test.setTimeout(0);
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-unsaved-')));
  fs.mkdirSync(work());
});
test.afterEach(async () => {
  await app?.close({ keepProfile: false });
  app = undefined;
  await removeDataDir(folder);
});

/** Starts the app over what the one before it left */
async function start() {
  await app?.close({ keepProfile: true });
  app = await launchApp({ userDataDir: dataDir(), logFile: test.info().outputPath('app.log') });
  await waitForAppReady(app.page);
  return { ...app, driver: createAppDriver(app.page, test.info().outputDir, app.app.process().pid) };
}

const message = (page: Page) => page.getByRole('form', { name: 'New message' }).locator('.ProseMirror');
const commitMessage = (page: Page) => page.getByRole('textbox', { name: 'Commit message' });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Name', exact: true });
const editorText = (page: Page) => page.locator('.editor-frame .view-lines').first();
const tell = (page: Page, surface: string, event: Record<string, unknown>) =>
  page.evaluate(([to, sent]) => (window as any).applicationState.sendToSurface(to, sent), [surface, event] as const);

/** Types over everything an editor holds */
async function typeOver(page: Page, label: RegExp, text: string) {
  await page.getByRole('textbox', { name: label }).focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(text);
}

/**
 * Empties the chat's text by its keys, as a person does. Playwright's `fill('')` selects it by script and presses Delete at
 * once, now and then before the editor has heard what is selected, which then deletes nothing
 */
async function emptyMessage(page: Page) {
  await message(page).press('ControlOrMeta+a');
  await message(page).press('Backspace');
}

/** Makes a script of this name, which is stored, and types code in it, which isn't */
async function typeInNewScript(page: Page, name: string, code: string) {
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Action' }).click();
  await nameField(page).fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await typeOver(page, /^Code of/, code);
}

/** Its code, once it is opened from the list */
async function codeOf(page: Page, script: string) {
  await page.getByRole('tree', { name: 'Scripts' }).getByRole('treeitem', { name: script }).click();
  return editorText(page);
}

test('all that was typed is there when the app starts again, until it is saved or given up', async () => {
  fs.writeFileSync(path.join(work(), 'poem.txt'), 'one\n');
  await execFileWhileWorking('git', ['init', '--quiet'], { cwd: work() });
  let { page, driver } = await start();

  await driver.navigate(SCRIPTS);
  await typeInNewScript(page, 'Count sheep', 'return 41;');
  await driver.navigate(THREADS);
  await tell(page, THREADS, { type: 'SHOW_CREATE_FORM' });
  await nameField(page).fill('Plan the garden');
  await driver.navigate(CODE);
  await tell(page, CODE, { type: 'explorer.SET_BASE_DIRECTORY', path: work() });
  await tell(page, CODE, { type: 'SELECT_PANEL', panel: 'explorer' });
  await page.getByRole('treeitem', { name: 'poem.txt', exact: true }).click();
  await expect(editorText(page)).toHaveText('one');
  await typeOver(page, /^Editor content/, 'eins');
  await tell(page, CODE, { type: 'SELECT_PANEL', panel: 'commit' });
  await commitMessage(page).fill('Say it in German');
  await expect.poll(() => kept().length, 'while the app runs, so that a crash loses none of it either').toBe(4);
  // The page goes as this is typed, and the next one asks for it at once
  await message(page).fill('Half a');
  await page.reload();
  await waitForAppReady(page);
  await expect(message(page)).toHaveText('Half a');
  await message(page).fill('Half a sentence');

  ({ page, driver } = await start());
  await expect(message(page)).toHaveText('Half a sentence');
  await driver.navigate(CODE);
  await expect(page.getByRole('tab', { name: 'poem.txt, not saved' })).toBeVisible();
  await expect(editorText(page)).toHaveText('eins');
  await tell(page, CODE, { type: 'SELECT_PANEL', panel: 'commit' });
  await expect(commitMessage(page)).toHaveValue('Say it in German');
  expect(fs.readFileSync(path.join(work(), 'poem.txt'), 'utf8'), 'nothing was saved for them').toBe('one\n');
  await driver.navigate(SCRIPTS);
  await expect(page.getByRole('region', { name: 'Count sheep', exact: true })).toBeVisible();
  await expect(editorText(page)).toHaveText('return 41;');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await driver.navigate(THREADS);
  await expect(nameField(page)).toHaveValue('Plan the garden');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();

  await emptyMessage(page);
  await driver.navigate(CODE);
  await commitMessage(page).fill('');
  await page.getByRole('textbox', { name: /^Editor content/ }).focus();
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => fs.readFileSync(path.join(work(), 'poem.txt'), 'utf8')).toBe('eins');
  await expect.poll(kept, 'nothing is left of it').toEqual([]);
});

test('what was typed in a window of its own waits for that window, or for the next start of the app', async () => {
  const { app: electron, page } = await start();
  const opened = electron.waitForEvent('window');
  await page.evaluate((surface) => (window as any).electronAPI.surfaces.popout(surface), SCRIPTS);
  const popout = await opened;
  await typeInNewScript(popout, 'Count sheep', 'return 41;');
  const closed = popout.waitForEvent('close');
  await popout.evaluate(() => (window as any).electronAPI.windowControls.close());
  await closed;

  const notice = page.getByRole('region', { name: 'Notifications' });
  await expect(notice).toContainText('Your unsaved changes in Scripts are kept');
  const openedAgain = electron.waitForEvent('window');
  await notice.getByRole('button', { name: 'Open window' }).click();
  await expect(await codeOf(await openedAgain, 'Count sheep')).toHaveText('return 41;');

  const { page: next, driver } = await start();
  await driver.navigate(SCRIPTS);
  await expect(await codeOf(next, 'Count sheep')).toHaveText('return 41;');
});
