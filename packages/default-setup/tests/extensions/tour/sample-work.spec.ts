// What there is in the copy of the app that a tour runs in: made-up work and a project of its own, and nothing of whoever
// takes the tour.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { services } from '@apackdev/sdk/services';
import { startApp } from '@apackdev/tools/testing/harness';
import { projectFolder, projectIsThere } from '#extensions/tour/be/project.ts';
import { AT_WORK, PAGE } from '#extensions/tour/story.ts';
import { lastFolder } from '#features/code/be/last-folder.ts';
import { onInit } from '#features/hooks.ts';
import { getField, query, transact } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';
import { drawn } from '../../_support/pages.ts';

beforeEach(() => {
  vi.stubEnv('APACK_TOUR', '1');
  vi.stubEnv('APACK_USER_DATA_DIR', folderOf());
  vi.stubEnv('GIT_CONFIG_GLOBAL', path.join(folderOf({ gitconfig: '[user]\n\tname = The person\n' }), 'gitconfig'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '');
});
afterEach(async () => {
  await projectIsThere();
  vi.unstubAllEnvs();
});

async function openCopy() {
  const app = await startApp({ systems: ['threads', 'sourceControl'] });
  await projectIsThere();
  return app;
}
const topics = () => query.of('Thread').all(['topic']);
const git = async (...args: string[]) => (await execFileWhileWorking('git', args, { cwd: projectFolder() })).stdout.trim();

it('is there from the start, with nothing to set up first', async () => {
  await openCopy();

  expect(services.onboarding.isComplete()).toBe(true);
  expect(topics()).toHaveLength(7);
  for (const { thread, topic } of AT_WORK) expect(getField(thread, 'topic')).toBe(topic);
  expect(drawn()).toMatch(new RegExp(`^Tideline\\(.*\\) ${PAGE.title.replace('?', '\\?')}$`));
  expect(lastFolder()).toBe(projectFolder());
});

it('has a project with a history, of which nobody but the made-up author knows', async () => {
  await openCopy();

  expect((await git('log', '--format=%an: %s', '--reverse')).split('\n')).toEqual([
    'Robin Vale: Start with the list of stations',
    'Robin Vale: Work a height out from its waves',
    'Robin Vale: Correct the datum of Brest',
    'Robin Vale: Find a station by its name',
  ]);
  expect(await git('status', '--porcelain')).toBe('');
  // The person may commit in there as well
  expect(await git('config', 'user.name')).toBe('Robin Vale');
});

it('has the files alone where there is no Git', async () => {
  const [program] = [path.join(folderOf(), 'git')];
  settingsOf('sourceControl').set({ path: ['gitPath'], value: program });
  await openCopy();

  expect(Object.keys(filesIn(projectFolder()))).toEqual([
    'README.md',
    'package.json',
    'src/moon.ts',
    'src/search.test.ts',
    'src/search.ts',
    'src/stations.ts',
    'src/tides.ts',
  ]);
});

it('is as the person left it when the pack starts again', async () => {
  await openCopy();
  const before = topics();
  fs.writeFileSync(path.join(projectFolder(), 'README.md'), 'Mine');

  transact(onInit);
  await projectIsThere();

  expect(topics()).toEqual(before);
  expect(filesIn(projectFolder())['README.md']).toBe('Mine');
});

it('is in no other app', async () => {
  vi.stubEnv('APACK_TOUR', '');
  await openCopy();

  expect(topics()).toEqual([]);
  expect(fs.existsSync(projectFolder())).toBe(false);
});
