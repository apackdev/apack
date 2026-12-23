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
import { expect, it } from 'vitest';
import { useDataDir } from './_support/data-dir.ts';
import { installPack } from './_support/installed-pack.ts';

const dataDir = useDataDir('server');
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm')).href;
const SERVER = path.resolve(import.meta.dirname, '../src/server.ts');

/** Runs it in the data directory, which holds no `.env` for it to read. `code` is what it exited with */
function runServer() {
  const running = execFileWhileWorking(process.execPath, ['--conditions=@apackdev/source', '--import', TSX, SERVER], { cwd: dataDir });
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

// Windows has no SIGTERM to send: there, and in the app, main asks over the process's own port (`boot/lifecycle.spec.ts`)
it.skipIf(process.platform === 'win32')('stops the app before it exits, when it is asked to end', async () => {
  const stopped = path.join(dataDir, 'stopped');
  await installPack(
    { id: 'memo', name: 'Memo', version: '1.0.0', lifecycle: { onShutdown: 'src/lifecycle.ts#onShutdown' } },
    `{ lifecycle: { onShutdown: () => require('node:fs').writeFileSync(${JSON.stringify(stopped)}, '') } }`,
  );
  const published = runtimeFilePath(resolveAppEnvironment().appDir);

  const { child, ended } = runServer();
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on('data', (chunk) => String(chunk).includes('API Server ready') && resolve());
    void ended.then(({ stderr }) => reject(new Error(`It ended before it was ready:\n${stderr}`)));
  });
  expect(fs.existsSync(published)).toBe(true);
  expect(fs.existsSync(stopped)).toBe(false);
  child.kill('SIGTERM');

  expect((await ended).code).toBe(0);
  expect(fs.existsSync(stopped)).toBe(true);
  expect(fs.existsSync(published)).toBe(false);
});
