// The panel's repository picker: the repositories under the folder the user opened, and choosing one moves the
// panels there while the folder opened stays, which is what the picker lists. Driven as a window drives it, over real
// repositories.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { answered } from '../../../_support/asks.ts';

const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const asWindow = { client: 'c-main' };
const git = (cwd: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd });

it('lists the repositories under the opened folder, and choosing one moves the panels there', async () => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-picker-')));
  dirs.push(folder);
  await git(folder, 'init', '--quiet', '--initial-branch=main');
  await git(folder, 'commit', '--quiet', '--allow-empty', '-m', 'outer');
  const nested = path.join(folder, 'tools', 'nested');
  fs.mkdirSync(nested, { recursive: true });
  await git(nested, 'init', '--quiet', '--initial-branch=main');
  app = await startApp({ systems: ['code', 'sourceControl'] });
  await app.connect();
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: folder });
  await app.settle();

  const { repositories } = await answered(app.ask('sourceControl', { type: 'findRepositories', under: folder }, asWindow));
  expect((repositories as { relative: string; kind: string }[]).map(({ relative, kind }) => [relative, kind])).toEqual([
    ['', 'top'],
    ['tools/nested', 'nested'],
  ]);

  await app.send('code', { type: 'SELECT_REPOSITORY', path: nested }, asWindow);
  await app.settle();

  expect(await answered(app.ask('code', { type: 'GET_CODE_START' }, asWindow))).toMatchObject({
    baseDirectory: nested,
    openedDirectory: folder,
  });
});

it('lists nothing under a folder that is not there', async () => {
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  const gone = path.join(os.tmpdir(), 'code-picker-that-is-not-there');

  expect(await answered(app.ask('sourceControl', { type: 'findRepositories', under: gone }, asWindow))).toEqual({
    repositories: [],
    truncated: false,
  });
});
