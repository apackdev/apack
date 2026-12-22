// A test run starts no Codex: the brain's Codex flow starts the server as it begins, so every spec that runs the
// brain would otherwise launch whatever Codex the machine has installed, signed in as its user.
// `start()` looks that Codex up itself, so no spec calls it outside the test environment: what it launches is given
// to `launchAppServer` by path
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, expect, it, vi } from 'vitest';
import type { CodexApprovalRequest } from '#features/code/be/services/codex/types.ts';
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

it.skipIf(process.platform === 'win32')(
  "launches with neither the app's own variables nor its model key, which every command Codex runs would get",
  async () => {
    folder = await mkdtemp(join(tmpdir(), 'codex-stand-in-'));
    const standIn = join(folder, 'codex');
    await writeFile(
      standIn,
      `#!${process.execPath}\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2), env: process.env }))\n`,
    );
    await chmod(standIn, 0o700);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-placeholder');
    vi.stubEnv('ELECTRON_RUN_AS_NODE', '1');
    vi.stubEnv('APACK_USER_DATA_DIR', '/stand-in/user-data');
    vi.stubEnv('KEPT_FOR_CODEX', 'yes');

    const { args, env } = JSON.parse(await text(launchAppServer(standIn).stdout!));

    expect(args).toEqual(['app-server', '--listen', 'stdio://']);
    expect(env).toMatchObject({ KEPT_FOR_CODEX: 'yes', PATH: process.env.PATH });
    for (const name of ['ANTHROPIC_API_KEY', 'ELECTRON_RUN_AS_NODE', 'NODE_ENV', 'APACK_USER_DATA_DIR'])
      expect(env, name).not.toHaveProperty(name);
  },
);

/** An app server that asks for each of `requests` once it is started, and tells the thread `codex-1` each answer it gets */
async function askingFor(requests: object[]) {
  folder = await mkdtemp(join(tmpdir(), 'codex-stand-in-'));
  const standIn = join(folder, 'codex');
  await writeFile(
    standIn,
    `#!${process.execPath}
const say = message => process.stdout.write(JSON.stringify(message) + '\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { method, id, ...answer } = JSON.parse(line);
  if (method === 'initialize') say({ id, result: {} });
  else if (method === 'initialized') for (const request of ${JSON.stringify(requests)}) say(request);
  else say({ method: 'guardianWarning', params: { threadId: 'codex-1', message: JSON.stringify({ id, ...answer }) } });
});
`,
  );
  await chmod(standIn, 0o700);
  const server = new CodexAppServer();
  const asked: CodexApprovalRequest[] = [];
  const answers: { id: number }[] = [];
  server.registerConsumer('codex-1', {
    onNotification: ({ method, params }) => {
      if (method === 'guardianWarning') answers.push(JSON.parse(params.message));
    },
    onApproval: (request) => {
      asked.push(request);
    },
  });
  await server.launch(standIn);
  return { server, asked, answers };
}

it.skipIf(process.platform === 'win32')(
  'hands an approval to the thread it is for, and answers every other request itself, so the turn never waits on nobody',
  async () => {
    const { server, asked, answers } = await askingFor([
      { id: 1, method: 'item/commandExecution/requestApproval', params: { threadId: 'codex-1', itemId: 'tool-1', command: 'ls' } },
      { id: 2, method: 'item/fileChange/requestApproval', params: { threadId: 'nobody', itemId: 'tool-1' } },
      { id: 3, method: 'item/tool/requestUserInput', params: { threadId: 'codex-1', itemId: 'tool-2', questions: [] } },
    ]);
    try {
      await vi.waitFor(() => expect(answers).toHaveLength(2));

      expect(asked).toEqual([
        { id: 1, method: 'item/commandExecution/requestApproval', params: { threadId: 'codex-1', itemId: 'tool-1', command: 'ls' } },
      ]);
      expect(answers).toEqual([
        { id: 2, result: { decision: 'decline' } },
        { id: 3, error: { code: -32601, message: 'apack does not answer item/tool/requestUserInput' } },
      ]);
    } finally {
      await server.stop();
    }
  },
);
