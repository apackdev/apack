// What each changed file adds and removes, beside it in the panel, and a stash's files read before it is applied.
// Driven through source control's commands as a window drives them, over a real repository.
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
const git = async (cwd: string, ...args: string[]) =>
  String(
    (await execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd })).stdout,
  ).trim();

it("answers the status with each file's count, and a stash's files without applying it", async () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-counts-')));
  dirs.push(directory);
  const write = (file: string, content: string) => fs.writeFileSync(path.join(directory, file), content);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  write('a.txt', 'one\ntwo\nthree\n');
  write('b.txt', 'b\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'first');
  write('b.txt', 'b, stashed\n');
  await git(directory, 'stash', 'push', '--quiet');
  write('a.txt', 'one\nTWO\nthree\nfour\n');
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();

  const asked = app.ask('sourceControl', { type: 'readStatus', directory }, asWindow);
  const data = await answered(asked);
  expect((data as { counts: unknown }).counts).toEqual([{ path: 'a.txt', staged: false, added: 2, removed: 1, binary: false }]);

  const peeked = app.ask('sourceControl', { type: 'readStashChanges', directory, index: 0 }, asWindow);
  expect(await answered(peeked)).toEqual([{ path: 'b.txt', status: 'modified', added: 1, removed: 1, binary: false }]);
  expect(fs.readFileSync(path.join(directory, 'b.txt'), 'utf8'), 'and the stash was not applied').toBe('b\n');
});
