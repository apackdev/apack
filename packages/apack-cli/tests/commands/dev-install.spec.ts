import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveToolApp } from '@apackdev/host/testing/tool-app';
import { writeApiRuntimeFile } from '@apackdev/host/transport/tool-socket';

const installPackFromLocal = vi.fn(async () => ({ dir: '/installed', missingDependencies: [] }));
vi.mock('@apackdev/host/packs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/host/packs')>()),
  installPackFromLocal,
}));

let userDataDir: string;
let appDir: string;
vi.mock('@apackdev/sdk/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@apackdev/sdk/env')>()),
  resolveAppEnvironment: () => ({
    env: 'development',
    userDataDir,
    appDir,
    packsDir: path.join(userDataDir, 'packs'),
    installedPacksFile: path.join(userDataDir, 'installed-packs.json'),
  }),
}));

beforeEach(() => {
  userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-install-'));
  appDir = path.join(userDataDir, 'apack');
  fs.mkdirSync(appDir, { recursive: true });
  installPackFromLocal.mockClear();
});
afterEach(() => {
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

describe('apack pack dev', () => {
  it('installs with the version and pack format of the dev app that last used the data dir, so both are checked', async () => {
    const { recordHostCompatibility } = await import('@apackdev/host/packs');
    recordHostCompatibility(userDataDir, { version: '0.9.1', packFormat: 3 });
    const { installToApp } = await import('../../src/commands/dev');

    await installToApp('/pack');

    expect(installPackFromLocal).toHaveBeenCalledWith('/pack', path.join(userDataDir, 'packs'), {
      hostVersion: '0.9.1',
      packFormat: 3,
      installedPacksFile: path.join(userDataDir, 'installed-packs.json'),
      settingsOverrides: expect.any(Function),
    });
  });

  it('reads the version at each install, as the dev app may start in between', async () => {
    const { recordHostCompatibility } = await import('@apackdev/host/packs');
    const { installToApp } = await import('../../src/commands/dev');
    await installToApp('/pack');
    recordHostCompatibility(userDataDir, { version: '1.0.0', packFormat: 1 });
    await installToApp('/pack');

    expect(installPackFromLocal.mock.calls.map((call) => (call as unknown[])[2])).toEqual([
      expect.objectContaining({
        hostVersion: undefined,
        packFormat: undefined,
        installedPacksFile: path.join(userDataDir, 'installed-packs.json'),
      }),
      expect.objectContaining({ hostVersion: '1.0.0', packFormat: 1, installedPacksFile: path.join(userDataDir, 'installed-packs.json') }),
    ]);
  });
});

describe('apack pack dev reloads', () => {
  const closing: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const close of closing.splice(0)) await close();
  });

  /** A running dev app that records what its packs are asked, and answers as `answer` says */
  async function runningApp(answer: () => unknown = () => undefined) {
    const asked: unknown[] = [];
    const app = await serveToolApp({
      appDir,
      answer: (to, name, args) => {
        asked.push({ to, name, args });
        return answer();
      },
    });
    closing.push(app.close);
    return { app, asked };
  }

  it('asks the running app to reload the pack', async () => {
    const { asked } = await runningApp();
    const { reloadPack } = await import('../../src/app/app-api.ts');

    expect(await reloadPack('my-pack')).toEqual({ status: 'delivered' });
    expect(asked).toEqual([{ to: 'host/packs', name: 'devReload', args: { packId: 'my-pack' } }]);
  });

  it("asks it to install the build at the pack's absolute root", async () => {
    const { asked } = await runningApp();
    const { installPackInApp } = await import('../../src/app/app-api.ts');

    expect(await installPackInApp('relative/pack')).toEqual({ status: 'delivered' });
    expect(asked).toEqual([{ to: 'host/packs', name: 'devInstall', args: { root: path.resolve('relative/pack') } }]);
  });

  it('tells no app, an app without a socket, a refusal and an app that went apart', async () => {
    const { reloadPack } = await import('../../src/app/app-api.ts');
    expect(await reloadPack('my-pack')).toMatchObject({ status: 'not-running', detail: expect.stringContaining('api-runtime.json') });

    writeApiRuntimeFile(appDir, { pid: process.pid });
    expect(await reloadPack('my-pack')).toMatchObject({
      status: 'not-running',
      detail: expect.stringContaining('no local tool socket'),
    });

    const { app } = await runningApp(() => {
      throw new Error('my-pack is being updated');
    });
    expect(await reloadPack('my-pack')).toEqual({ status: 'failed', detail: 'my-pack is being updated' });

    // A record of an app that quit without removing it
    await app.close();
    writeApiRuntimeFile(appDir, { pid: process.pid, socket: app.address, token: 'the-token' });
    expect(await reloadPack('my-pack')).toMatchObject({ status: 'unreachable', detail: expect.stringContaining(app.address) });
  });

  it('says the app went when it quits before it answered', async () => {
    const { reloadPack } = await import('../../src/app/app-api.ts');
    const { app } = await runningApp(() => {
      void app.close();
      return new Promise(() => {});
    });
    expect(await reloadPack('my-pack')).toMatchObject({ status: 'unreachable' });
  });
});

describe('what an app takes from a build', () => {
  /** A completed build's receipt, as `apack pack build` seals it */
  function writeReceipt(root: string, files: Record<string, string>) {
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'integrity.json'), JSON.stringify({ files }));
  }

  it('is what its backend loads, and in a packaged app, which no dev server serves, the frontend too', async () => {
    const { backendRevision, packRevision } = await import('../../src/build/watch');
    const root = path.join(userDataDir, 'pack');
    const build = {
      'apack.json': 'm1',
      'runtime/index.cjs': 'b1',
      'runtime/content/notes.content.json': 'c1',
      'runtime/fe.js': 'f1',
      'runtime/fe.js.map': 's1',
      'runtime/canvas-x.js': 'k1',
    };
    writeReceipt(root, build);
    const first = { backend: backendRevision(root), pack: packRevision(root) };
    const moved = (change: Record<string, string>) => {
      writeReceipt(root, { ...build, ...change });
      return { backend: backendRevision(root) !== first.backend, pack: packRevision(root) !== first.pack };
    };

    expect(moved({ 'runtime/fe.js': 'f2', 'runtime/canvas-y.js': 'k2' })).toEqual({ backend: false, pack: true });
    expect(moved({ 'runtime/index.cjs': 'b2' })).toEqual({ backend: true, pack: true });
    expect(moved({ 'runtime/content/notes.content.json': 'c2' })).toEqual({ backend: true, pack: true });
    expect(moved({ 'runtime/fe.js.map': 's2' }), 'a comment, which only a source map shows').toEqual({ backend: false, pack: false });
  });
});

describe('the environment apack pack dev targets', () => {
  it('reads the bundle channel even when a beta tag carries a production app', async () => {
    const { hostEnvironment, developmentHostEnv } = await import('../../src/commands/dev');
    expect(hostEnvironment({ kind: 'source', root: '/repo' })).toBe('development');
    const resources = path.join(userDataDir, 'apack.app', 'Contents', 'Resources', 'app');
    fs.mkdirSync(resources, { recursive: true });
    const executable = path.join(userDataDir, 'apack.app', 'Contents', 'MacOS', 'apack');
    for (const channel of ['production', 'beta', 'preview']) {
      fs.writeFileSync(path.join(resources, 'build-manifest.json'), JSON.stringify({ channel }));
      const app = { kind: 'packaged', executable, version: '0.4.0-beta.1' } as const;
      expect(hostEnvironment(app)).toBe(channel);
      if (channel === 'production') expect(() => developmentHostEnv(app, true)).toThrow('This bundle is production');
      else {
        expect(() => developmentHostEnv(app, false)).toThrow('requires --profile');
        expect(developmentHostEnv(app, true)).toBe(channel);
      }
    }
    fs.writeFileSync(path.join(resources, 'build-manifest.json'), '{"channel":"development"}');
    expect(() => hostEnvironment({ kind: 'packaged', executable, version: '0.4.0' })).toThrow('Invalid packaged channel');
  });
});
