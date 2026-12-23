// A repository whose own configuration names a program for git to run is not asked anything until the window
// trusts it: the window is told what it would run, and trusting it is remembered in the code settings. The
// repository and the program are real ones, driven through source control's commands as a window drives them.
import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { featureSettings } from '#generated/settings.ts';
import { answered, refused } from '../../../_support/asks.ts';

const dirs: string[] = [];
/** The repository each case is over */
let directory = '';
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

/** Source control over a repository whose configuration names a file monitor, which says it ran by making a file */
async function sourceControlOverARepositoryThatRunsAProgram() {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-trust-')));
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-trust-program-')));
  dirs.push(directory, outside);
  await git(directory, 'init', '--quiet', '--initial-branch=main');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'one\n');
  await git(directory, 'add', '.');
  await git(directory, 'commit', '--quiet', '-m', 'first');
  fs.writeFileSync(path.join(directory, 'a.txt'), 'two\n');
  const program = path.join(outside, 'monitor.sh');
  const ran = path.join(outside, 'ran');
  fs.writeFileSync(program, `#!/bin/sh\necho ran >> '${ran}'\nexit 0\n`);
  fs.chmodSync(program, 0o755);
  await git(directory, 'config', 'core.fsmonitor', program);
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
  return { program, ran: () => fs.existsSync(ran), repository: path.join(directory, '.git') };
}
const askForStatus = () => app!.ask('sourceControl', { type: 'readStatus', directory }, asWindow);

it('tells the window what the repository would have git run, having run none of it', async () => {
  const { program, ran, repository } = await sourceControlOverARepositoryThatRunsAProgram();

  const asked = askForStatus();

  expect(await refused(asked)).toMatchObject({
    code: 'untrusted',
    trust: { repository, asks: [{ kind: 'setting', key: 'core.fsmonitor', value: program, file: path.join(directory, '.git', 'config') }] },
  });
  expect(ran()).toBe(false);
});

it('reads the repository once the window trusts it, and remembers that in the code settings', async () => {
  const { ran, repository } = await sourceControlOverARepositoryThatRunsAProgram();
  await refused(askForStatus());

  await answered(app!.ask('sourceControl', { type: 'trustRepository', directory, repository }, asWindow));

  const status = (await answered(askForStatus())) as { files: { path: string }[] };
  expect(status.files.map((file) => file.path)).toEqual(['a.txt']);
  expect(ran(), 'git runs what the repository names, as it does in a terminal').toBe(true);
  expect(featureSettings.forFeature('code').get().trustedRepositories).toEqual([repository]);
});

// Trusting is a write like any: what the user said stands whether or not the window they said it in is still there
it('is trusted still when the window that asked has gone', async () => {
  const { repository } = await sourceControlOverARepositoryThatRunsAProgram();
  const gone = new AbortController();

  const trusted = app!.ask('sourceControl', { type: 'trustRepository', directory, repository }, { ...asWindow, signal: gone.signal });
  gone.abort();
  await expect(trusted, 'nobody is answered').rejects.toThrow('aborted');

  await expect.poll(() => featureSettings.forFeature('code').get().trustedRepositories).toEqual([repository]);
});

// The path arrives from a window: trust is given to the repository the panel is over, and to no other by name
it('does not trust a repository other than the one it is showing', async () => {
  const { ran } = await sourceControlOverARepositoryThatRunsAProgram();

  const trusted = app!.ask('sourceControl', { type: 'trustRepository', directory, repository: '/somewhere/else/.git' }, asWindow);

  expect(await refused(trusted)).toMatchObject({
    message: 'That is not the repository this panel is showing',
  });
  expect(featureSettings.forFeature('code').get().trustedRepositories).toEqual([]);
  expect(await refused(askForStatus())).toMatchObject({ code: 'untrusted' });
  expect(ran()).toBe(false);
});
