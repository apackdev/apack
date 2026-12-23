// A file that is open in an editor is looked at whenever something may have written it that no event told of: git, and
// whatever has the code system check. The watch here reports nothing, as one on a busy machine may not.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { FSWatcher } from 'chokidar';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { answered } from '../../../_support/asks.ts';

let app: Awaited<ReturnType<typeof startApp>>;
let directory: string;
let file: string;
beforeEach(() => {
  vi.spyOn(FSWatcher.prototype, 'add').mockReturnThis();
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-open-files-')));
  file = path.join(directory, 'a.txt');
  fs.writeFileSync(file, 'committed\n');
});
afterEach(async () => {
  await app.stop();
  vi.restoreAllMocks();
  resetTestData();
  fs.rmSync(directory, { recursive: true, force: true });
});

const asWindow = { client: 'c-main' };
async function codeOverDirectory() {
  app = await startApp({ systems: ['code', 'sourceControl'] });
  await app.connect();
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: directory });
  await app.settle();
}
const readFile = () => answered(app.ask('code', { type: 'readFile', path: file }, asWindow));
/** Waits, as the file's tab does, for another version of it than the one given */
const changedFrom = (version: string) => answered(app.ask('code', { type: 'waitForChange', path: file, version }, asWindow));

it('says when a discard wrote it, and when putting it back did', async () => {
  const git = (...args: string[]) =>
    execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: directory });
  await git('init', '--quiet', '--initial-branch=main');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'first');
  fs.writeFileSync(file, 'committed\nand an edit\n');
  await codeOverDirectory();

  const edited = await readFile();
  const discarded = changedFrom(edited.version);
  const { id } = await answered(app.ask('sourceControl', { type: 'discard', directory, paths: ['a.txt'] }, asWindow));
  await discarded;
  const committed = await readFile();
  expect(committed.content).toBe('committed\n');

  const restored = changedFrom(committed.version);
  await answered(app.ask('sourceControl', { type: 'restoreDiscarded', directory, id }, asWindow));
  await restored;
  expect((await readFile()).content).toBe('committed\nand an edit\n');
});

it('says when it was written, once the code system is told something may have changed', async () => {
  await codeOverDirectory();
  const { version } = await readFile();
  const changed = changedFrom(version);
  await app.settle();

  fs.writeFileSync(file, 'written by a command\n');
  await app.send('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });

  expect(await changed).not.toBe(version);
});
