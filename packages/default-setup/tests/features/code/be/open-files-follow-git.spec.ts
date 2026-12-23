// What git writes into a file that is open in an editor is told to every window, under the path the file was opened by,
// also where the file's own watch missed it. The watch here reports nothing, as one on a busy machine may not.
import { afterEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { startApp } from '@apackdev/testing/harness';
import { answered } from '../../../_support/asks.ts';

vi.mock('chokidar', () => {
  const silent = { on: () => silent, add: () => silent, unwatch: () => silent, close: async () => {} };
  return { watch: () => silent };
});

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

it('says which open file a discard wrote, and which putting it back did', async () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-open-files-')));
  dirs.push(directory);
  const git = (...args: string[]) =>
    execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: directory });
  await git('init', '--quiet', '--initial-branch=main');
  const file = path.join(directory, 'a.txt');
  fs.writeFileSync(file, 'committed\n');
  await git('add', '.');
  await git('commit', '--quiet', '-m', 'first');
  fs.writeFileSync(file, 'committed\nand an edit\n');

  const app = await startApp({ systems: ['code'] });
  const ask = (event: { type: string; [field: string]: unknown }) => app.ask('code', event, { client: 'c-main' });
  const changed = () =>
    app
      .emitted('code')
      .filter((event) => event.type === 'explorer.FILE_CHANGED_EXTERNALLY')
      .map((event) => (event.data as { path: string }).path);
  await app.connect();
  await app.send('code', { type: 'SET_BASE_DIRECTORY', path: directory });
  await app.settle();
  await answered(ask({ type: 'explorer.READ_FILE', path: file }));

  // Each write is a change of its own, so which of them the file was first looked at between does not matter
  await expect
    .poll(async () => {
      const { kept } = (await answered(ask({ type: 'commit.REVERT_FILE', path: 'a.txt' }))) as { kept: { id: string } };
      await app.nextEmit('code', 'commit.REPOSITORY_CHANGED');
      await answered(ask({ type: 'commit.RESTORE_DISCARDED', id: kept.id }));
      await app.nextEmit('code', 'commit.REPOSITORY_CHANGED');
      return changed().length;
    })
    .toBeGreaterThan(1);
  expect([...new Set(changed())]).toEqual([file]);
});
