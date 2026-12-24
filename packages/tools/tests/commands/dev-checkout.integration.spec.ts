// `apack pack dev` on a checkout's app. Its windows load the pack's frontend from a dev server, whose address the app reads
// as it starts with the pack or is given it, and not again before the pack changes. So the server has to answer by then, and
// what a save of the frontend changes is served and given to nobody.
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { createServer } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FRONTEND_ENTRY } from '@apackdev/host/pack-format';
import { resolveAppEnvironment, type AppEnv } from '@apackdev/sdk/utils';
import type { PackManifest } from '@apackdev/sdk/framework';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { settles } from '@apackdev/sdk/testing/waiting';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { publishSession } from '@apackdev/host/dev-session';
import { PACK_LAYOUT } from '@apackdev/host/packs';
import { DEV_SERVER_HOST, devServerUrl } from '@apackdev/host/packs/dev-server';
import { serveToolApp } from '@apackdev/host/testing/tool-app';
import { startEsbuild, write } from '../_support/pack-builds.ts';
import { sealDist } from '../_support/sealed-pack.ts';

const { spawn, builds, folder } = vi.hoisted(() => ({ spawn: vi.fn(), builds: [] as string[][], folder: { path: '' } }));
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn,
}));
vi.mock('../../src/app/pack-host', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/pack-host.ts')>()),
  cliDirs: () => ({ data: path.join(folder.path, 'data') }),
  resolvePackHost: () => ({ kind: 'source', root: path.join(folder.path, 'checkout') }),
}));
// The watcher is the real one, and so is the dev server. A build is a stand-in that writes what one of these sources would
vi.mock('../../src/build/watch.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/build/watch.ts')>()),
  runPackBuild: async (root: string, args: string[]) => {
    builds.push(args);
    const built = { [PACK_LAYOUT.runtimeEntry]: fs.readFileSync(path.join(root, 'src/sibling.ts'), 'utf8') };
    sealDist(root, { manifest: MANIFEST, options: args, built });
  },
}));
import { dev } from '../../src/commands/dev.ts';
import { DEV_SERVER_PORT } from '../../src/build/fe-bundler.ts';

const PACK = 'served-pack';
const MANIFEST: PackManifest = {
  id: PACK,
  name: 'Served',
  version: '1.0.0',
  features: { memos: { description: 'Memos.', surface: { label: 'Memos', icon: 'NotebookPen', page: true } } },
};
/** What the app did with the pack, each with what it was answered where a window of it would load the frontend from */
let took: { it: string; loads: Promise<number | string> }[];
let userDataDir: string;

function takes(it: string): void {
  const url = devServerUrl(userDataDir, PACK, `/${PACK_LAYOUT.feEntry}`);
  const loads = url
    ? fetch(url).then(
        (response) => response.status,
        (error: Error) => error.message,
      )
    : Promise.resolve('the installed build');
  took.push({ it, loads });
}

/** A running app, as far as this command knows one */
const serveApp = () =>
  serveToolApp({
    appDir: resolveAppEnvironment({ env: 'development', userDataDir }).appDir,
    answer: () => takes('is given it'),
  });

/** The servers of the apps that have exited, which are let go by hand: that of an app that was killed outlives it */
const orphans: ReturnType<typeof serveApp>[] = [];
/** An app that is up once it is started, and has exited once it is told to stop */
function startApp(_executable: string, _args: string[], { env }: SpawnOptions): ChildProcess {
  const { APACK_ENV, APACK_USER_DATA_DIR } = env!;
  ({ userDataDir } = resolveAppEnvironment({ env: APACK_ENV as AppEnv, userDataDir: APACK_USER_DATA_DIR }));
  takes('starts');
  fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '9\n');
  const app = serveApp();
  const child = Object.assign(new EventEmitter(), {
    pid: process.pid,
    exitCode: null,
    signalCode: null as NodeJS.Signals | null,
    kill: () => {
      orphans.push(app);
      child.signalCode = 'SIGTERM';
      child.emit('exit', null, 'SIGTERM');
      return true;
    },
  });
  return child as unknown as ChildProcess;
}

/** What tells this process that it ends, and the ways it does */
const own: EventEmitter = process;
const ENDS = ['exit', 'SIGINT', 'SIGTERM'];
let root: string;
let listeners: Map<string, readonly unknown[]>;
/** What is left of the profile each time this process was told to exit, and the code it was told */
let exits: { code: unknown; isProfileLeft: boolean }[];
beforeEach(() => {
  folder.path = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-dev-checkout-')));
  root = packFixture({
    at: path.join(folder.path, 'pack'),
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    files: {
      'pack.ts': `export default definePack({ id: '${PACK}', hostVersion: '*' });\n`,
      [FRONTEND_ENTRY]: "export { default } from '../view.ts';\n",
      'src/view.ts': "export default 'frontend 1';\n",
      'src/sibling.ts': 'export const sibling = 1;\n',
    },
  });
  write(path.join(folder.path, 'checkout'), {
    'package.json': '{}',
    'node_modules/electron/index.js': "module.exports = '/electron';\n",
  });
  took = [];
  exits = [];
  builds.length = 0;
  spawn.mockReset().mockImplementation(startApp);
  startEsbuild();
  vi.spyOn(process, 'cwd').mockReturnValue(root);
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    exits.push({ code, isProfileLeft: fs.existsSync(userDataDir) });
    return undefined as never;
  });
  listeners = new Map(ENDS.map((event) => [event, own.listeners(event)]));
  for (const level of ['log', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  for (const key of ['APACK_HOST', 'APACK_HOST_ROOT', 'APACK_HOST_EXECUTABLE']) vi.stubEnv(key, undefined);
});
afterEach(() => {
  for (const event of ENDS) for (const listener of added(event)) own.off(event, listener);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(folder.path, { recursive: true, force: true, maxRetries: 10 });
});

/** What this run has listening for the end of its process */
const added = (event: string) =>
  (own.listeners(event) as ((signal: string) => void)[]).filter((listener) => !listeners.get(event)!.includes(listener));

/** `apack pack dev`, and what ends it as a signal does */
function startSession(...args: string[]) {
  const ended = dev(args).then(
    () => Promise.reject(new Error('The session ended')),
    (error: Error) => Promise.reject(error),
  );
  return {
    settles: (look: () => void | Promise<void>) => Promise.race([settles(look), ended]),
    async terminate() {
      const server = devServerUrl(userDataDir, PACK, '')!;
      ended.catch(() => {});
      for (const listener of added('SIGTERM')) listener('SIGTERM');
      // Which is the last the session closes before it waits for the app
      await settles(() => expect(fetch(server)).rejects.toThrow('fetch failed'));
      for (const app of orphans.splice(0)) await (await app).close();
      await settles(() => expect(exits).not.toEqual([]));
    },
  };
}

const answers = async () => Promise.all(took.map(async ({ it, loads }) => [it, await loads]));

it('serves the frontend by the time the app starts, and gives it what else is saved', async () => {
  const session = startSession('--fresh', '--rm');
  await session.settles(() => expect(took).toHaveLength(2));
  expect(await answers()).toEqual([
    ['starts', 200],
    ['is given it', 200],
  ]);

  write(root, { 'src/view.ts': "export default 'frontend 2';\n" });
  const page = devServerUrl(userDataDir, PACK, '/src/view.ts')!;
  await session.settles(async () => expect(await (await fetch(page)).text()).toContain('frontend 2'));
  await session.settles(() => expect(builds).toHaveLength(2));
  write(root, { 'src/sibling.ts': 'export const sibling = 2;\n' });
  await session.settles(() => expect(took).toHaveLength(3));
  // The save of the frontend came first, and the app was given nothing for it
  expect(await answers()).toHaveLength(3);
  expect(builds).toEqual(Array(3).fill(['--dev']));

  await session.terminate();
  expect(exits[0], 'the first to end the process is the session, once its profile is gone').toEqual({ code: 0, isProfileLeft: false });
  await expect(fetch(page)).rejects.toThrow('fetch failed');
});

// A window that lost its server looks for one at the same address, and loads its page again when it answers
it('goes on serving while what the server is made from is broken, and has another in its place once that is repaired', async () => {
  // Another session's, which has the first port as this one starts and is gone before it needs its second server
  const other = createServer().listen(DEV_SERVER_PORT, DEV_SERVER_HOST);
  // What has the port here already does as well
  await new Promise((resolve) => other.once('listening', resolve).once('error', resolve));
  const session = startSession('--fresh');
  await session.settles(() => expect(took).toHaveLength(2));
  const page = devServerUrl(userDataDir, PACK, '/src/view.ts')!;
  other.close();
  const problems = vi.spyOn(console, 'error').mockImplementation(() => {});

  // One that can't be loaded, and one that can and is of no use to the server
  for (const [config, problem] of [
    ["throw new Error('half written');\n", 'half written'],
    ["export default { content: ['./src/**/*.ts'], presets: 1 };\n", 'iterable'],
  ] as const) {
    write(root, { 'tailwind.config.ts': config });
    await session.settles(() => expect(problems).toHaveBeenCalledWith(expect.stringContaining(problem)));
    expect((await fetch(page)).status).toBe(200);
  }

  const servers = () => vi.mocked(console.log).mock.calls.filter(([line]) => String(line).startsWith('Dev server running'));
  expect(servers()).toHaveLength(1);
  write(root, { 'tailwind.config.ts': "export default { content: ['./src/**/*.ts'] };\n" });
  await session.settles(() => expect(servers()).toHaveLength(2));
  expect(devServerUrl(userDataDir, PACK, '/src/view.ts')).toBe(page);
  expect((await fetch(page)).status).toBe(200);
  await session.terminate();
});

it('serves it by the time an app that runs already is given the pack', async () => {
  userDataDir = path.join(folder.path, 'data', 'profiles', 'mine');
  const app = await serveApp();
  const host = { kind: 'source', root: path.join(folder.path, 'checkout') } as const;
  publishSession({ host, env: 'development', debugPort: 9, dataDir: userDataDir, supervisorPid: process.pid, startedBy: 'dev' });

  const session = startSession('--profile', 'mine');
  await session.settles(() => expect(took).toHaveLength(1));
  expect(await answers()).toEqual([['is given it', 200]]);
  expect(spawn).not.toHaveBeenCalled();

  await session.terminate();
  expect(devServerUrl(userDataDir, PACK, ''), 'what a window that loads now is told').toBeNull();
  await app.close();
});
