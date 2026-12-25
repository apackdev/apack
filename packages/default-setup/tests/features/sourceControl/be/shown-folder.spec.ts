// What is held open for a folder — its watches while it is shown, its repository while anybody uses it — is let go of
// once nobody does: on Windows an open one holds the folder in place. The folders, their repositories and their watches
// are real ones.
import { afterEach, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitWatcherService } from '@apackdev/git';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { holdRepository, repositoryOf, withRepository } from '#features/sourceControl/be/repositories.ts';

const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function repositoryFolder() {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'source-control-shown-')));
  dirs.push(directory);
  await execFileWhileWorking('git', ['init', '--quiet', directory]);
  return directory;
}

it('watches the folder that is shown and holds its repository, until another is shown or it stops', async () => {
  const watched = vi.spyOn(GitWatcherService.prototype, 'startWatching');
  const watcherOf = (nth: number) => watched.mock.contexts[nth] as GitWatcherService | undefined;
  const [first, second] = [await repositoryFolder(), await repositoryFolder()];
  app = await startApp({ systems: ['sourceControl'] });

  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory: first });
  await expect.poll(() => watcherOf(0)?.isActive()).toBe(true);
  expect(repositoryOf(first)).toBeDefined();

  await app.send('sourceControl', { type: 'FOLDER_SHOWN', directory: second });
  await expect.poll(() => watcherOf(1)?.isActive()).toBe(true);
  expect(watcherOf(0)!.isActive()).toBe(false);
  await expect.poll(() => repositoryOf(first)).toBeUndefined();
  expect(repositoryOf(second)).toBeDefined();

  app.stop();
  await expect.poll(() => watcherOf(1)!.isActive()).toBe(false);
  await expect.poll(() => repositoryOf(second)).toBeUndefined();
});

it('is one repository for everybody who uses a folder at once, closed once the last of them is done', async () => {
  const close = vi.spyOn(AppGitRepository.prototype, 'close');
  const directory = await repositoryFolder();

  const shown = holdRepository(directory);
  await withRepository(directory, (repository) => expect(repository).toBe(shown.repository));
  expect(close, 'somebody still uses it').not.toHaveBeenCalled();

  await shown.release();
  await shown.release();
  expect(close).toHaveBeenCalledTimes(1);

  await withRepository(directory, (repository) => expect(repository, 'a closed one is not used again').not.toBe(shown.repository));
  expect(close).toHaveBeenCalledTimes(2);
});

it('lets go of a repository when the work with it fails', async () => {
  const directory = await repositoryFolder();

  await expect(withRepository(directory, () => Promise.reject(new Error('refused')))).rejects.toThrow('refused');

  expect(repositoryOf(directory)).toBeUndefined();
});
