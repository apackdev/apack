// Source control from the window to git and back, over a repository on this disk: what is done in the panel is what git
// then says of the repository, and what is done in the repository elsewhere is in the panel by itself.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { test, expect } from '@apackdev/tools/testing';

const CODE = 'default-setup/code';

let folder: string;
test.beforeEach(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-source-control-')));
  await git('init', '--quiet', '--initial-branch', 'main');
  await git('config', 'user.name', 'Test');
  await git('config', 'user.email', 'test@example.com');
  await git('config', 'commit.gpgsign', 'false');
  write('poem.txt', 'one\ntwo\n');
  write('notes.txt', 'as it was\n');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'Begin');
});
test.afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const write = (name: string, text: string) => fs.writeFileSync(path.join(folder, name), text);
const git = async (...args: string[]) => (await execFileWhileWorking('git', args, { cwd: folder })).stdout.trim();

const fileIn = (page: Page, list: string, name: string) =>
  page
    .getByRole('tree', { name: list, exact: true })
    .getByRole('treeitem')
    .filter({ has: page.getByText(name, { exact: true }) });

test('a change is looked at, staged, committed and carried to another branch, and git says the same', async ({ app, appPage: page }) => {
  write('poem.txt', 'one\nzwei\n');
  await app.navigate(CODE);
  await page.evaluate(
    ([surface, open]) => (window as any).applicationState.sendToSurface(surface, { type: 'explorer.SET_BASE_DIRECTORY', path: open }),
    [CODE, folder],
  );
  await page
    .getByRole('navigation', { name: 'Panels of Code' })
    .getByRole('button', { name: /^Source control/ })
    .click();

  await fileIn(page, 'Changes', 'poem.txt').click();
  await expect(page.getByRole('tab', { name: /^poem\.txt \(unstaged\)/, selected: true })).toBeVisible();
  await expect(page.locator('.monaco-diff-editor')).toContainText('zwei');

  await fileIn(page, 'Changes', 'poem.txt').getByRole('button', { name: 'Stage', exact: true }).click();
  await expect(fileIn(page, 'Staged changes', 'poem.txt')).toBeVisible();
  await expect.poll(() => git('diff', '--cached', '--name-only')).toBe('poem.txt');

  await page.getByRole('textbox', { name: 'Commit message' }).fill('Say it in German');
  await page.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect.poll(() => git('log', '-1', '--format=%s')).toBe('Say it in German');
  await expect(page.getByText('No changes to commit')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Commit message' })).toHaveValue('');

  await page.getByRole('button', { name: 'Create new branch' }).click();
  await page.getByRole('dialog', { name: 'New branch' }).getByRole('textbox', { name: 'Name' }).fill('topic');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Branch: topic' })).toBeVisible();
  expect(await git('branch', '--show-current')).toBe('topic');

  // Nothing of the app does this, and the panel has it all the same
  write('notes.txt', 'as it is now\n');
  await expect(fileIn(page, 'Changes', 'notes.txt')).toBeVisible();

  await page.getByRole('button', { name: 'Branch: topic' }).click();
  await page.getByRole('tree', { name: 'Branches' }).getByText('main', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Branch: main' })).toBeVisible();
  expect(await git('branch', '--show-current')).toBe('main');
  await expect(fileIn(page, 'Changes', 'notes.txt'), 'what was not committed came along').toBeVisible();
});
