// The panel runs the git the user set, or the first one installed where git usually is, and when that git cannot
// be used it says why and what to do. Driven through source control's commands as a window drives them, over a real repository.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { settingsOf } from '#generated/settings.ts';
import { gitPath } from '#features/sourceControl/be/git-program.ts';
import { refused } from '../../../_support/asks.ts';

const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const asWindow = { client: 'c-main' };

it('says there is no git where the user set it, and what to do about it', async () => {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-git-path-')));
  dirs.push(directory);
  await execFileWhileWorking('git', ['init', '--quiet', '--initial-branch=main'], { cwd: directory });
  const nowhere = path.join(directory, 'no-git-here');
  settingsOf('code').set({ path: ['cliPaths', 'git'], value: nowhere });
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();

  const asked = app.ask('sourceControl', 'readStatus', { directory }, asWindow);

  const data = await refused(asked);
  expect(data).toMatchObject({ code: 'git-not-found' });
  expect((data as { message: string }).message).toContain(nowhere);
  expect((data as { message: string }).message).toContain('Settings → Providers');
});

it('takes the path the user set as it is, and otherwise one that is there', () => {
  settingsOf('code').set({ path: ['cliPaths', 'git'], value: ' /opt/tools/git ' });
  expect(gitPath()).toBe('/opt/tools/git');
  settingsOf('code').set({ path: ['cliPaths', 'git'], value: '' });
  const found = gitPath();
  expect(found === 'git' || fs.existsSync(found)).toBe(true);
});
