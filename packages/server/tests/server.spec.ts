// The API's process, run from source as Electron main runs its build: what it says when the app doesn't start, and how
// it ends. Main reads the first (`packages/main/src/modules/api-server/process-manager.ts`) and shows it to the user.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runtimeFilePath } from '@apackdev/host/transport/tool-socket';
import { resolveAppEnvironment } from '@apackdev/sdk/env';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { _getLmdbPath } from '@apackdev/sdk/utils';
import { describe, expect, it } from 'vitest';
import { useDataDir } from './_support/data-dir.ts';
import { installPack } from './_support/installed-pack.ts';

const dataDir = useDataDir('server');
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm')).href;
const SERVER = path.resolve(import.meta.dirname, '../src/server.ts');

/** Runs it in the data directory, which holds no `.env` for it to read, after `first`. `code` is what it exited with */
function runServer(first = '') {
  const imports = ['--import', TSX, '--import', `data:text/javascript,${encodeURIComponent(first)}`];
  const running = execFileWhileWorking(process.execPath, ['--conditions=@apackdev/source', ...imports, SERVER], { cwd: dataDir });
  const ended = running.then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    ({ code, stdout, stderr }) => ({ code, stdout, stderr }) as { code: number; stdout: string; stderr: string },
  );
  return { child: running.child, ended };
}

it("says why the app didn't start, in the line main reads, and exits with 1", async () => {
  const file = path.join(_getLmdbPath(), 'data.mdb');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'something else '.repeat(1000));

  const { code, stderr } = await runServer().ended;

  const fatal = stderr.split('\n').filter((line) => line.startsWith('{"__fatal":'));
  expect(fatal.map((line) => JSON.parse(line))).toEqual([
    { __fatal: true, message: expect.stringContaining("isn't a file this LMDB reads"), stack: expect.any(String), source: 'startApp' },
  ]);
  expect(code).toBe(1);
  fs.rmSync(path.dirname(file), { recursive: true });
});

describe('a running app', () => {
  /** What the pack did as it stopped: `told` at once, `done` a turn later */
  const told = path.join(dataDir, 'told');
  const done = path.join(dataDir, 'done');
  const fail = path.join(dataDir, 'fail');
  const published = () => fs.existsSync(runtimeFilePath(resolveAppEnvironment().appDir));

  /** Runs one with a pack that has something left to do when it stops, and that throws where nobody catches it once `fail` is there */
  async function runReadyServer(first?: string) {
    await installPack(
      {
        id: 'memo',
        name: 'Memo',
        version: '1.0.0',
        lifecycle: { onInit: 'src/lifecycle.ts#onInit', onShutdown: 'src/lifecycle.ts#onShutdown' },
      },
      `{ lifecycle: {
        onInit() {
          const { existsSync } = require('node:fs');
          setInterval(() => { if (existsSync(${JSON.stringify(fail)})) throw new Error('nobody caught this'); }, 20);
        },
        async onShutdown() {
          const { writeFileSync } = require('node:fs');
          writeFileSync(${JSON.stringify(told)}, '');
          await new Promise((resolve) => setImmediate(resolve));
          writeFileSync(${JSON.stringify(done)}, '');
        },
      } }`,
    );
    for (const file of [told, done, fail]) fs.rmSync(file, { force: true });
    const { child, ended } = runServer(first);
    await new Promise<void>((resolve, reject) => {
      child.stdout!.on('data', (chunk) => String(chunk).includes('API Server ready') && resolve());
      void ended.then(({ stderr }) => reject(new Error(`It ended before it was ready:\n${stderr}`)));
    });
    expect(published()).toBe(true);
    expect(fs.existsSync(told)).toBe(false);
    return { child, ended };
  }

  // Windows has no SIGTERM to send: there, and in the app, main asks over the process's own port (`boot/lifecycle.spec.ts`)
  it.skipIf(process.platform === 'win32')(
    'has stopped, with all that its packs had left to do, before it exits when it is asked to end',
    async () => {
      const { child, ended } = await runReadyServer();
      child.kill('SIGTERM');

      expect((await ended).code).toBe(0);
      expect(fs.existsSync(done)).toBe(true);
      expect(published()).toBe(false);
    },
  );

  it.skipIf(process.platform === 'win32')('stops its packs as it does otherwise when its connections cannot be closed', async () => {
    const { child, ended } = await runReadyServer(
      `import net from 'node:net'; net.Server.prototype.close = () => { throw new Error('the socket is stuck'); };`,
    );
    child.kill('SIGTERM');

    const { code, stderr } = await ended;
    expect(stderr).toContain('Closing the connections failed: Error: the socket is stuck');
    expect(code).toBe(0);
    expect(fs.existsSync(done)).toBe(true);
  });

  it('is told to stop when an error nobody caught ends the process, which waits for nothing', async () => {
    const { ended } = await runReadyServer();
    fs.writeFileSync(fail, '');

    const { code, stderr } = await ended;
    expect(code).toBe(1);
    expect(stderr).toContain('nobody caught this');
    expect(fs.existsSync(told)).toBe(true);
    expect(fs.existsSync(done)).toBe(false);
    expect(published()).toBe(false);
  });
});
