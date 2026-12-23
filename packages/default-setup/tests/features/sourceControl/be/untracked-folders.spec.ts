// A window opens an untracked folder's row to see what is in it, and opens a file of it as a new file. The
// repository is a real one, driven through source control's commands as a window drives them.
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

const git = (cwd: string, ...args: string[]) =>
  execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd });
const asWindow = { client: 'c-main' };

/** Source control over a repository with one tracked file and a folder of two files git tracks nothing in */
async function sourceControlOverAnUntrackedFolder() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-folders-')));
  dirs.push(directory);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'tracked\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'first');
  fs.mkdirSync(path.join(directory, 'third-party/lib'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'third-party/lib/one.js'), 'one\n');
  fs.writeFileSync(path.join(directory, 'third-party/two.js'), 'two\n');
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return directory;
}

it('tells the window the folder as one row, and what is in it when the row is opened', async () => {
  const directory = await sourceControlOverAnUntrackedFolder();

  const asked = app!.ask('sourceControl', { type: 'readStatus', directory }, asWindow);
  const status = (await answered(asked)) as { files: object[] };
  expect(status.files).toEqual([{ path: 'third-party/', status: 'untracked', staged: false, isDirectory: true }]);

  const opened = app!.ask('sourceControl', { type: 'readUntracked', directory, path: 'third-party/' }, asWindow);
  expect(await answered(opened)).toEqual({
    files: ['third-party/lib/one.js', 'third-party/two.js'],
    truncated: false,
  });
});

// A file of the folder has no row of its own in the status, and is a new file all the same
it('shows a file of the folder as a new file: nothing on the left, the file on the right', async () => {
  const directory = await sourceControlOverAnUntrackedFolder();

  const call = app!.ask('sourceControl', { type: 'readDiff', directory, path: 'third-party/lib/one.js', staged: false }, asWindow);

  expect(await answered(call)).toMatchObject({
    path: 'third-party/lib/one.js',
    originalContent: '',
    modifiedContent: 'one\n',
  });
});
