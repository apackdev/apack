// A test run starts no Codex: the brain's Codex flow starts the server as it begins, so every spec that runs the
// brain would otherwise launch whatever Codex the machine has installed, signed in as its user.
// `start()` looks that Codex up itself, so no spec calls it outside the test environment: what it launches is given
// to `launchAppServer` by path
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, expect, it, vi } from 'vitest';
import { CodexAppServer, launchAppServer } from '#features/code/be/services/codex/app-server.ts';

let folder: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

it('does not start in the test environment, and says a spec stands the service in', async () => {
  const server = new CodexAppServer();

  await expect(server.start()).rejects.toThrow('not started in the test environment');

  expect(server.status).toBe('stopped');
});

it.skipIf(process.platform === 'win32')("launches with neither the app's own variables nor its model key, which every command Codex runs would get", async () => {
  folder = await mkdtemp(join(tmpdir(), 'codex-stand-in-'));
  const standIn = join(folder, 'codex');
  await writeFile(standIn, `#!${process.execPath}\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2), env: process.env }))\n`);
  await chmod(standIn, 0o700);
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-placeholder');
  vi.stubEnv('ELECTRON_RUN_AS_NODE', '1');
  vi.stubEnv('APACK_USER_DATA_DIR', '/stand-in/user-data');
  vi.stubEnv('KEPT_FOR_CODEX', 'yes');

  const { args, env } = JSON.parse(await text(launchAppServer(standIn).stdout!));

  expect(args).toEqual(['app-server', '--listen', 'stdio://']);
  expect(env).toMatchObject({ KEPT_FOR_CODEX: 'yes', PATH: process.env.PATH });
  for (const name of ['ANTHROPIC_API_KEY', 'ELECTRON_RUN_AS_NODE', 'NODE_ENV', 'APACK_USER_DATA_DIR']) expect(env, name).not.toHaveProperty(name);
});
