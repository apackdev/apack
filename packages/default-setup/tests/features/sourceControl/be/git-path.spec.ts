// Which git repositories are worked with: the one at the path that was set, or the first one installed where git usually
// is. When that one can't be used, the panel and the page of Settings say why and what to do, and once it can be, or
// another one is set, an open repository is worked with by that. Driven as a window drives it, over a real repository.
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { settingsOf } from '#generated/settings.ts';
import { gitPath } from '#features/sourceControl/be/git-program.ts';
import { answered, refused } from '../../../_support/asks.ts';

/** A repository, which source control shows */
let directory: string;
/** Holds the programs a case makes, apart from the repository */
let programs: string;
let app: Awaited<ReturnType<typeof startApp>> | undefined;
beforeEach(async () => {
  directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-git-path-')));
  programs = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'code-git-programs-')));
  await execFileWhileWorking('git', ['init', '--quiet', '--initial-branch=main'], { cwd: directory });
});
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of [directory, programs]) fs.rmSync(dir, { recursive: true, force: true });
});

const setGit = (program: string) => settingsOf('sourceControl').set({ path: ['gitPath'], value: program });
async function showTheRepository() {
  app = await startApp({ systems: ['sourceControl'] });
  await app.connect();
  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory });
  await app.settle();
}
const ask = (name: string, args: { directory?: string } = {}) => app!.ask('sourceControl', name, args, { client: 'c-main' });
const readStatus = () => ask('readStatus', { directory });

/** Puts a program at `file` that is git, and writes down that it was run */
function installGit(file: string): { wasRun: () => boolean } {
  const ran = `${file}-ran`;
  fs.writeFileSync(file, `#!/bin/sh\necho >> '${ran}'\nexec git "$@"\n`);
  fs.chmodSync(file, 0o755);
  return { wasRun: () => fs.existsSync(ran) };
}

it('takes the path that was set as it is, and otherwise one that is there', () => {
  setGit(' /opt/tools/git ');
  expect(gitPath()).toBe('/opt/tools/git');
  setGit('');
  const found = gitPath();
  expect(found === 'git' || fs.existsSync(found)).toBe(true);
});

it('says there is no git where it was set, and what to do about it', async () => {
  const nowhere = path.join(programs, 'git');
  setGit(nowhere);
  await showTheRepository();

  const failure = await refused(readStatus());

  expect(failure).toMatchObject({ code: 'git-not-found' });
  expect(failure.message).toContain(nowhere);
  expect(failure.message).toContain('Settings → Source control');
});

it('reads the repository once there is a git where it was set', async () => {
  const program = path.join(programs, 'git');
  setGit(program);
  await showTheRepository();
  await refused(readStatus());

  installGit(program);

  expect(await answered(readStatus())).toMatchObject({ branch: 'main' });
});

it('has the windows read again once for each time somebody comes back, while there is no git', async () => {
  setGit(path.join(programs, 'git'));
  await showTheRepository();
  await refused(readStatus());
  const said = app!.emitted('code').length;

  for (let look = 1; look <= 2; look++) {
    await app!.send('sourceControl', { type: 'CHECK', byWindow: true });
    await app!.settle();
    expect(app!.emitted('code')).toHaveLength(said + look);
    await refused(readStatus());
    await app!.settle();
    expect(app!.emitted('code'), 'nobody is told of a read that was refused').toHaveLength(said + look);
  }
});

it('works with another git as soon as its path is set, and has every window read again', async () => {
  await showTheRepository();
  await answered(readStatus());
  const program = path.join(programs, 'git');
  const { wasRun } = installGit(program);

  setGit(program);
  await app!.nextEmit('code', 'repository.CHANGED');
  await answered(readStatus());

  expect(wasRun()).toBe(true);
});

it('says which git it works with, and why that is none', async () => {
  await showTheRepository();
  const program = path.join(programs, 'git');

  setGit(program);
  const missing = await answered(ask('checkGit'));
  expect(missing).toMatchObject({ program, problem: `There is no git at ${program}.` });
  expect(missing).not.toHaveProperty('version');

  installGit(program);
  const { stdout } = await execFileWhileWorking('git', ['--version']);
  const found = await answered(ask('checkGit'));
  expect(found.program).toBe(program);
  expect(stdout).toContain(` ${found.version}`);
  expect(found.version).toMatch(/^\d+\.\d+/);
});
