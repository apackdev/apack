// The code surface's `defaultBaseDirectory` is where the explorer opens. Changing it moves the explorer there at once;
// any other change to the code settings leaves the explorer where the user took it. Wherever it is, new threads work
// there too, and without a default it is where the app starts the next time.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GitWatcherService } from '@apackdev/git';
import { getTestSettings, startApp } from '@apackdev/tools/testing/harness';
import { cliService } from '#features/code/be/services/cli.ts';
import { repositoryOf } from '#features/sourceControl/be/repositories.ts';
import { query } from '#generated/ears.ts';

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-default-dir-'));
  dirs.push(dir);
  return dir;
};
let app: Awaited<ReturnType<typeof startApp>> | undefined;

afterEach(() => {
  app?.stop();
  app = undefined;
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const setCodeSetting = async (key: string, value: unknown) => {
  getTestSettings().set({ kind: 'feature', featureRef: 'default-setup/code' }, [key], value);
  await app!.settle();
};
const explorerDirectory = () => (app!.system('code').read().data as { baseDirectory: string | null }).baseDirectory;

describe("the code explorer's directory", () => {
  it('retains the repository and its watches for repeated selection', async () => {
    const watched = vi.spyOn(GitWatcherService.prototype, 'startWatching');
    app = await startApp({ systems: ['code', 'sourceControl'] });
    await app.connect();
    const directory = tempDir();
    await setCodeSetting('defaultBaseDirectory', directory);
    await app.settle();
    const before = repositoryOf(directory);
    expect(before).toBeDefined();
    await expect.poll(() => watched.mock.calls.length).toBe(1);
    // Choosing the folder that is already open moves nothing, so no window is told the directory changed
    const refreshes = () => app!.emitted('code').filter((event) => event.type === 'BASE_DIRECTORY_CHANGED').length;
    const originalRefreshes = refreshes();
    const revision = getTestSettings().getSnapshot().revision;

    for (let i = 0; i < 3; i++) {
      await app.send('code', { type: 'SET_BASE_DIRECTORY', path: directory });
    }
    await app.settle();
    expect(getTestSettings().getSnapshot().revision).toBe(revision);
    expect(repositoryOf(directory)).toBe(before);
    expect(watched).toHaveBeenCalledTimes(1);
    expect(refreshes()).toBe(originalRefreshes);
  });

  it('moves when defaultBaseDirectory changes', async () => {
    app = await startApp({ systems: ['code'] });
    await app.connect();
    const defaultDir = tempDir();

    await setCodeSetting('defaultBaseDirectory', defaultDir);

    expect(explorerDirectory()).toBe(defaultDir);
  });

  it('stays where the user browsed when another setting changes', async () => {
    app = await startApp({ systems: ['code'] });
    await app.connect();
    const [defaultDir, browsed] = [tempDir(), tempDir()];
    await setCodeSetting('defaultBaseDirectory', defaultDir);
    await app.send('code', { type: 'SET_BASE_DIRECTORY', path: browsed });
    await app.settle();
    expect(explorerDirectory()).toBe(browsed);

    await setCodeSetting('enablePreview', false);
    expect(explorerDirectory()).toBe(browsed);
  });

  it('is the last one the user opened as the app starts again, where the settings name none', async () => {
    const both = () => [explorerDirectory(), cliService.workingFolder()];
    const [first, last] = [tempDir(), tempDir()];
    app = await startApp({ systems: ['code'] });
    for (const path of [first, last]) await app.send('code', { type: 'SET_BASE_DIRECTORY', path });
    await app.settle();
    await app.stop();
    app = await startApp({ systems: ['code'] });
    await app.settle();
    expect(both()).toEqual([last, last]);
    expect(query.of('LastFolder').count()).toBe(1);
  });

  it('is where new threads work, whether the user opened it, made it the default one or starts in it', async () => {
    app = await startApp({ systems: ['code'] });
    const [defaultDir, browsed] = [tempDir(), tempDir()];
    const browse = async () => {
      await app!.send('code', { type: 'SET_BASE_DIRECTORY', path: browsed });
      await app!.settle();
    };
    const both = () => [explorerDirectory(), cliService.workingFolder()];
    await browse();
    expect(both()).toEqual([browsed, browsed]);
    await setCodeSetting('defaultBaseDirectory', defaultDir);
    expect(both()).toEqual([defaultDir, defaultDir]);

    await browse();
    await app.stop();
    app = await startApp({ systems: ['code'] });
    await app.settle();
    expect(both()).toEqual([defaultDir, defaultDir]);
  });

  it("is the first project's until the user opens one, and new threads ask for theirs", async () => {
    const project = tempDir();
    getTestSettings().set({ kind: 'app' }, ['projects'], [{ name: 'A project', directories: [project], color: '#3B82F6' }]);
    app = await startApp({ systems: ['code'] });
    await app.settle();
    expect(explorerDirectory()).toBe(project);
    expect(cliService.workingFolder()).toBeUndefined();
  });
});
