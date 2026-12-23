// The Codex app server as a process: how it is started and what it is sent, and who answers what it asks
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { afterEach, expect, it, vi } from 'vitest';
import type { CodexApprovalRequest, CodexQuestionsRequest } from '#features/code/be/services/codex/types.ts';
import { CodexAppServer, launchAppServer } from '#features/code/be/services/codex/app-server.ts';
import { featureSettings } from '#generated/settings.ts';
import { installFakeAgents } from '../../../../../_support/fake-agents/install.ts';

let folder: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  if (folder) await rm(folder, { recursive: true, force: true });
  folder = undefined;
});

it("starts no Codex of the machine's in a test run, which would act as its user", async () => {
  const server = new CodexAppServer();

  await expect(server.start()).rejects.toThrow('A test run starts only the codex set as its path, and none is set');

  expect(server.status).toBe('stopped');
});

it.skipIf(process.platform === 'win32')('has whoever needs it while it is starting wait for it to have started', async () => {
  folder = await mkdtemp(join(tmpdir(), 'codex-stand-in-'));
  const fakes = installFakeAgents(folder);
  vi.stubEnv('CODEX_HOME', join(folder, 'codex-home'));
  featureSettings.forFeature('code').set({ path: ['cliPaths', 'codex'], value: fakes.paths.codex });
  fakes.startSlowly();
  const server = new CodexAppServer();
  try {
    const first = server.start();
    await vi.waitFor(() => expect(server.status).toBe('starting'));
    const second = server.start().then(() => server.startThread({ cwd: folder }));
    fakes.release('start');

    await expect(second).resolves.toMatchObject({ cwd: folder });
    await first;
    expect(fakes.journal().filter(({ agent }) => agent === 'codex')).toHaveLength(1);
  } finally {
    await server.stop();
  }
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
  const asked: (CodexApprovalRequest | CodexQuestionsRequest)[] = [];
  const answers: { id: number }[] = [];
  server.registerConsumer('codex-1', {
    onNotification: ({ method, params }) => {
      if (method === 'guardianWarning') answers.push(JSON.parse(params.message));
    },
    onApproval: (request) => {
      asked.push(request);
    },
    onQuestions: (request) => {
      asked.push(request);
    },
  });
  await server.launch(standIn);
  return { server, asked, answers };
}

it.skipIf(process.platform === 'win32')(
  'hands what is asked of the user to the thread it is for, and answers the rest itself, so no turn waits on nobody',
  async () => {
    const command = {
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: { threadId: 'codex-1', itemId: 'tool-1', command: 'ls' },
    };
    const question = { id: 'store', header: 'Store', question: 'Which store?', isOther: true, isSecret: false, options: null };
    const questions = {
      id: 2,
      method: 'item/tool/requestUserInput',
      params: { threadId: 'codex-1', turnId: 'turn-1', itemId: 'tool-2', questions: [question], isBlocking: true },
    };
    const { server, asked, answers } = await askingFor([
      command,
      questions,
      { id: 3, method: 'item/fileChange/requestApproval', params: { threadId: 'nobody', itemId: 'tool-1' } },
      { id: 4, method: 'item/tool/requestUserInput', params: { threadId: 'nobody', itemId: 'tool-1', questions: [question] } },
      { id: 5, method: 'item/tool/call', params: { threadId: 'codex-1' } },
    ]);
    try {
      await vi.waitFor(() => expect(answers).toHaveLength(3));

      expect(asked).toEqual([command, questions]);
      expect(answers).toEqual([
        { id: 3, result: { decision: 'decline' } },
        { id: 4, result: { answers: {} } },
        { id: 5, error: { code: -32601, message: 'apack does not answer item/tool/call' } },
      ]);

      server.respondToApproval(1, 'accept');
      server.answerQuestions(2, { store: { answers: ['SQLite'] } });
      await vi.waitFor(() => expect(answers).toHaveLength(5));
      expect(answers.slice(3)).toEqual([
        { id: 1, result: { decision: 'accept' } },
        { id: 2, result: { answers: { store: { answers: ['SQLite'] } } } },
      ]);
    } finally {
      await server.stop();
    }
  },
);
