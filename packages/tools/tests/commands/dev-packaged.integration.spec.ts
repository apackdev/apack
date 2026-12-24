// `apack pack dev` on a packaged app. Such an app loads a pack from the build that is installed and from nowhere else, a
// dev server included, and takes no install request while it runs. So a save has to end as an app started again on what
// was saved, wherever in the pack it was.
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveAppEnvironment, type AppEnv } from '@apackdev/sdk/utils';
import type { PackManifest } from '@apackdev/sdk/framework';
import { settles } from '@apackdev/sdk/testing/waiting';
import { PACK_LAYOUT } from '@apackdev/host/packs';
import { devServerMarkerPath } from '@apackdev/host/packs/dev-server';
import { removeApiRuntimeFile, writeApiRuntimeFile } from '@apackdev/host/transport/tool-socket';
import { write } from '../_support/pack-builds.ts';
import { sealDist } from '../_support/sealed-pack.ts';

const { spawn, builds, folder } = vi.hoisted(() => ({ spawn: vi.fn(), builds: [] as string[][], folder: { path: '' } }));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn,
}));
vi.mock('../../src/app/pack-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/pack-host.ts')>()),
  cliDirs: () => ({ data: path.join(folder.path, 'data') }),
  resolvePackHost: () => ({
    kind: 'packaged',
    executable: path.join(folder.path, 'apack Beta.app/Contents/MacOS/apack Beta'),
    version: '1.0.0',
  }),
}));
// The watcher is the real one. A build is a stand-in that writes what one of these sources would
vi.mock('../../src/build/watch.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/build/watch.ts')>()),
  runPackBuild: async (root: string, args: string[]) => {
    builds.push(args);
    const [backend, frontend] = ['src/backend.ts', 'src/view.vue'].map((file) => fs.readFileSync(path.join(root, file), 'utf8'));
    const built = { [PACK_LAYOUT.runtimeEntry]: backend!, [PACK_LAYOUT.feEntry]: frontend! };
    sealDist(root, { manifest: MANIFEST, options: args, built });
  },
}));
import { dev } from '../../src/commands/dev.ts';

const PACK = 'packaged-pack';
const MANIFEST: PackManifest = {
  id: PACK,
  name: 'Packaged',
  version: '1.0.0',
  features: { notes: { description: 'Notes.', surface: { label: 'Notes', icon: 'Notebook', page: true } } },
};
/** What each app that was started had installed of the pack: its backend and its frontend */
const started: string[][] = [];
let app: ChildProcess;
let userDataDir: string;

/** An app that is up once it is started, and gone once it is told to stop */
function startApp(_executable: string, _args: string[], { env }: SpawnOptions): ChildProcess {
  const { APACK_ENV, APACK_USER_DATA_DIR } = env!;
  const { appDir, packsDir, ...rest } = resolveAppEnvironment({ env: APACK_ENV as AppEnv, userDataDir: APACK_USER_DATA_DIR });
  userDataDir = rest.userDataDir;
  started.push([PACK_LAYOUT.runtimeEntry, PACK_LAYOUT.feEntry].map((file) => fs.readFileSync(path.join(packsDir, PACK, file), 'utf8')));
  writeApiRuntimeFile(appDir, { pid: process.pid });
  const child = Object.assign(new EventEmitter(), {
    pid: process.pid,
    exitCode: null,
    signalCode: null as NodeJS.Signals | null,
    kill: () => {
      child.signalCode = 'SIGTERM';
      removeApiRuntimeFile(appDir);
      queueMicrotask(() => child.emit('exit', null, 'SIGTERM'));
      return true;
    },
  });
  return (app = child as unknown as ChildProcess);
}

let root: string;
beforeEach(() => {
  folder.path = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-dev-packaged-')));
  root = path.join(folder.path, 'pack');
  write(root, {
    'pack.ts': `export default definePack({ id: '${PACK}', hostVersion: '*' });\n`,
    'package.json': '{ "type": "module" }',
    'src/backend.ts': 'backend 1',
    'src/view.vue': 'frontend 1',
  });
  write(path.join(folder.path, 'apack Beta.app/Contents/Resources/app'), { 'build-manifest.json': JSON.stringify({ channel: 'beta' }) });
  started.length = builds.length = 0;
  spawn.mockImplementation(startApp);
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  // The session's own ways out, which would outlive it here
  vi.spyOn(process, 'on').mockReturnValue(process);
  for (const level of ['log', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  for (const key of ['APACK_HOST', 'APACK_HOST_ROOT', 'APACK_HOST_EXECUTABLE']) vi.stubEnv(key, undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(folder.path, { recursive: true, force: true, maxRetries: 10 });
});

it('starts the app again on every build that changed what it loads, the frontend included', async () => {
  const session = dev(['--profile', 'mine']);
  const ended = session.then(() => Promise.reject(new Error('The session ended')));
  const settlesMeanwhile = (look: () => void) => Promise.race([settles(look), ended]);
  await settlesMeanwhile(() => expect(started).toEqual([['backend 1', 'frontend 1']]));

  const saves = [
    ['src/view.vue', 'frontend 2', ['backend 1', 'frontend 2']],
    ['src/backend.ts', 'backend 2', ['backend 2', 'frontend 2']],
    ['src/view.vue', 'frontend 3', ['backend 2', 'frontend 3']],
  ] as const;
  for (const [file, text, installed] of saves) {
    write(root, { [file]: text });
    await settlesMeanwhile(() => expect(started.at(-1)).toEqual(installed));
  }

  // One start for each, on builds that hold the frontend wherever the pack is
  expect(started).toHaveLength(4);
  expect(builds).toEqual(Array(4).fill(['--dev', '--frontend']));
  expect(fs.existsSync(devServerMarkerPath(userDataDir, PACK)), 'a dev server the app has no use for').toBe(false);

  // The session ends with its app
  app.kill();
  await expect(ended).rejects.toThrow('The session ended');
});

it('starts no app for a session that was told to end while the pack was copied', async () => {
  vi.mocked(console.log).mockImplementation((line: unknown) => {
    if (!String(line).startsWith('Installing pack into')) return;
    const [, terminate] = vi.mocked(process.on).mock.calls.find(([event]) => (event as string) === 'SIGTERM')!;
    (terminate as () => void)();
  });
  await expect(dev(['--profile', 'mine'])).rejects.toMatchObject({ name: 'AbortError' });
  expect(started).toEqual([]);
});
