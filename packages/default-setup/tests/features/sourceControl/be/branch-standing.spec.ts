// The branch picker's branches, each local one with how it stands against what it follows, and the remotes there are. Driven
// through source control's commands as a window drives them, over a real clone.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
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

it("answers the branches with each local one's standing against what it follows, and the remotes", async () => {
  const remote = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-standing-remote-')));
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-standing-')));
  dirs.push(remote, parent);
  const commit = async (cwd: string, message: string) => git(cwd, 'commit', '--quiet', '--allow-empty', '-m', message);
  await git(remote, 'init', '--quiet', '--initial-branch=main');
  await commit(remote, 'one');
  const directory = path.join(parent, 'clone');
  await git(parent, 'clone', '--quiet', remote, directory);
  await commit(directory, 'mine');
  await commit(remote, 'theirs');
  await git(directory, 'fetch', '--quiet');
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();

  const read = () => answered(app!.ask('sourceControl', 'readBranches', { directory }, asWindow));
  expect(await read()).toMatchObject({ standing: { main: { upstream: 'origin/main', ahead: 1, behind: 1 } }, remotes: ['origin'] });

  await git(directory, 'remote', 'remove', 'origin');
  expect(await read()).toMatchObject({ standing: { main: { ahead: 0, behind: 0 } }, remotes: [] });
});
