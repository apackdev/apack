// What is Codex's own: one app server for every session, what it is told with each turn, and what it asks
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { settles } from '@apackdev/sdk/testing';
import type { SessionAt, ToolUse } from '#features/agents/be/provider.ts';
import { connect } from '#features/agents/be/providers/codex/app-server.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import type { CodexNotification, CodexQuestion, CodexRequest, CommandAction } from '#features/agents/be/providers/codex/protocol.ts';
import { answerWithoutAsking, requestFor, resultOf } from '#features/agents/be/providers/codex/requests.ts';
import type { CodexSettings } from '#features/agents/be/providers/codex/settings.ts';
import { createToolReader } from '#features/agents/be/providers/codex/tools.ts';
import { settingsOf } from '#features/agents/be/settings-schema.ts';
import type { RequestAnswer } from '#features/agents/be/types.ts';
import { settingsOf as featureSettingsOf } from '#generated/settings.ts';
import { agentsAtWork, listener, takeTurn } from '../_support/agents-at-work.ts';

const work = agentsAtWork();

const turn = (text: string, over: Parameters<typeof takeTurn>[3] = {}) => takeTurn(codexAgent, work.folder, text, over);
const sessionAt = (ref: string): SessionAt => ({ ref, cwd: work.folder, addDirs: [], settings: () => settingsOf(codexAgent.settings) });

/** What the app server was asked by that name, oldest first */
const askedOf = (method: string) =>
  work.fakes.journal().flatMap(({ told }) => (told?.method === method ? [told.params as Record<string, unknown>] : []));

describe('its settings', () => {
  it('are told with each turn, and never written into the configuration it has of its own', async () => {
    const first = await turn('say one', { addDirs: ['/another/folder'] });
    await first.ended;
    const settings = { network: true, approvals: 'auto_review', webSearch: 'live', sandbox: 'workspace-write' };
    await (
      await turn('say two', { ref: first.ref, settings })
    ).ended;
    await (
      await turn('say three', { settings: { sandbox: 'read-only' } })
    ).ended;

    expect(askedOf('turn/start').map(({ sandboxPolicy, approvalsReviewer }) => ({ sandboxPolicy, approvalsReviewer }))).toEqual([
      {
        sandboxPolicy: { type: 'workspaceWrite', writableRoots: ['/another/folder'], networkAccess: false },
        approvalsReviewer: 'user',
      },
      { sandboxPolicy: { type: 'workspaceWrite', writableRoots: [], networkAccess: true }, approvalsReviewer: 'auto_review' },
      { sandboxPolicy: { type: 'readOnly' }, approvalsReviewer: 'user' },
    ]);
    expect(askedOf('config/value/write')).toEqual([]);
  });

  it('that it takes only as it opens a session go to a copy, which knows what was said', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('recall', { ref: first.ref, settings: { webSearch: 'live' } });
    await heard.ended;

    expect(heard.text).toBe('I was told: say one | recall');
    expect(heard.ref).not.toBe(first.ref);
    expect(askedOf('thread/fork')).toMatchObject([{ threadId: first.ref, config: { web_search: 'live' } }]);
  });

  it('that did not change leave a session as it is open', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('say two', { ref: first.ref });
    await heard.ended;
    expect(heard.ref).toBe(first.ref);
    expect([...askedOf('thread/fork'), ...askedOf('thread/resume')]).toEqual([]);
  });

  it('answer what it asks once the user has handed that to its reviewer, also in the turn that goes on', async () => {
    const settings = { ...settingsOf(codexAgent.settings) };
    const { heard, sink } = listener();
    const text = 'run one then run two then say done';
    const running = await codexAgent.start(
      { cwd: work.folder, addDirs: [], text, images: [], plan: false, settings: () => settings },
      sink,
    );
    const { id } = await heard.asks();
    settings.approvals = 'auto_review';
    running.answer(id, { kind: 'permission', choice: 'accept' });
    expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(heard.states).toEqual(['running', 'ok', 'running', 'ok']);
  });
});

describe('what a turn used', () => {
  it('is counted over all it did, and how full the session is by the last of that', async () => {
    const first = await turn('say one');
    await first.ended;
    const heard = await turn('say one two then say three', { ref: first.ref });
    await heard.ended;
    expect(heard.usage).toEqual({
      tokens: { input: 200, output: 3, cacheRead: 40 },
      window: { tokens: 121, max: 200_000, percentage: 0 },
    });
  });

  it('has what it thought with told apart', async () => {
    const heard = await turn('think well now then say one');
    await heard.ended;
    expect(heard.usage.tokens).toEqual({ input: 100, output: 3, cacheRead: 20, reasoning: 2 });
  });
});

it.each<[does: string, Array<CommandAction['type']>, ToolUse['kind']]>([
  ['reads files alone', ['read', 'read'], 'read'],
  ['looks through files alone', ['listFiles', 'search'], 'search'],
  ['does more than one of these', ['read', 'search'], 'run'],
  ['does what it can not tell', ['read', 'unknown'], 'run'],
  ['is not said to do anything', [], 'run'],
])('says of a command that %s what it does', (_, types, kind) => {
  const uses: Array<Partial<ToolUse>> = [];
  const { started } = createToolReader({ tool: (_id, use) => uses.push(use), changed: () => {} });
  const commandActions = types.map((type) => ({ type }));
  started({ type: 'commandExecution', id: 'item-1', status: 'inProgress', command: 'any', cwd: '/', commandActions });
  expect(uses).toMatchObject([{ tool: 'command', summary: 'any', kind }]);
});

describe('the app server', () => {
  const starts = () => work.fakes.journal().filter(({ agent }) => agent === 'codex');

  it('is started once, however many need it while it starts', async () => {
    work.fakes.startSlowly();
    const both = Promise.all([turn('say one'), turn('say two')]);
    await settles(() => expect(starts()).toHaveLength(1));
    work.fakes.release('start');
    for (const heard of await both) expect(await heard.ended).toEqual({ outcome: 'done' });
    expect(starts()).toHaveLength(1);
  });

  it('is started again where it could not be the first time', async () => {
    const program = work.fakes.paths.codex;
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program: '/no/such/codex' } });
    await expect(turn('say one')).rejects.toThrow('nothing is at /no/such/codex');
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program } });
    expect(await (await turn('say one')).ended).toEqual({ outcome: 'done' });
  });

  it('has each turn it was in fail with how it ended', async () => {
    const waiting = await turn('wait for-ever');
    const dying = await turn('die');
    const how = { outcome: 'failed', error: expect.stringContaining('Codex ended with exit code 3: fake-codex: gone') };
    expect(await dying.ended).toEqual(how);
    expect(await waiting.ended).toEqual(how);
  });

  it('takes one turn of a session at a time, whoever asks for the second', async () => {
    const waiting = await turn('wait go');
    await expect(turn('say one', { ref: waiting.ref })).rejects.toThrow('has a turn going on in another thread');
    work.fakes.release('go');
    expect(await waiting.ended).toEqual({ outcome: 'done' });
    expect(await (await turn('say one', { ref: waiting.ref })).ended).toEqual({ outcome: 'done' });
  });

  it('is answered whatever it asks: by the turn it is for, or for nobody, or that the app does not know it', async () => {
    const program = join(work.folder, 'codex.cjs');
    const question = { id: 'store', header: 'Store', question: 'Which store?', isOther: true, isSecret: false, options: null };
    const requests = [
      { id: 1, method: 'item/commandExecution/requestApproval', params: { threadId: 'thread-1', itemId: 'tool-1', command: 'ls' } },
      { id: 2, method: 'item/fileChange/requestApproval', params: { threadId: 'nobody', itemId: 'tool-1' } },
      { id: 3, method: 'item/tool/requestUserInput', params: { threadId: 'nobody', itemId: 'tool-1', questions: [question] } },
      { id: 4, method: 'item/tool/call', params: { threadId: 'thread-1' } },
    ];
    // It asks all of it once it is told a name, and says each answer it gets back as a message of the thread
    await writeFile(
      program,
      `#!${process.execPath}
const say = (message) => console.log(JSON.stringify(message));
const tell = (text) => say({ method: 'item/completed', params: { threadId: 'thread-1', item: { type: 'agentMessage', id: '1', text } } });
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { method, id } = JSON.parse(line);
  if (method === undefined) tell(line);
  else if (id !== undefined) say({ id, result: {} });
  if (method === 'thread/name/set') for (const request of ${JSON.stringify(requests)}) say(request);
});
`,
      { mode: 0o700 },
    );
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: { program } });
    const server = await connect();
    const asked: CodexRequest[] = [];
    const answers: object[] = [];
    const heard = ({ method, params }: CodexNotification) => {
      if (method === 'item/completed' && params.item.type === 'agentMessage') answers.push(JSON.parse(params.item.text));
    };
    server.listen('thread-1', { heard, asked: (request) => asked.push(request), gone: () => undefined });
    await server.request('thread/name/set', { threadId: 'thread-1', name: 'go' });

    await settles(() => expect(answers).toHaveLength(3));
    expect(asked.map(({ id }) => id)).toEqual([1]);
    expect(answers).toEqual([
      { id: 2, result: { decision: 'decline' } },
      { id: 3, result: { answers: {} } },
      { id: 4, error: { code: -32601, message: 'apack does not answer item/tool/call' } },
    ]);
    server.answer(1, { decision: 'accept' });
    await settles(() => expect(answers.at(-1)).toEqual({ id: 1, result: { decision: 'accept' } }));
  });
});

describe('what it asks', () => {
  const settings = settingsOf(codexAgent.settings) as unknown as CodexSettings;
  const ofTurn = { threadId: 'thread-1', turnId: 'turn-1', itemId: 'item-1' };
  const question = (id: string, options: string[] = [], over: Partial<CodexQuestion> = {}): CodexQuestion => ({
    id,
    header: id,
    question: `The ${id}?`,
    isOther: true,
    isSecret: false,
    options: options.length > 0 ? options.map((label) => ({ label, description: '' })) : null,
    ...over,
  });
  const questions = (...asked: CodexQuestion[]): CodexRequest => ({
    id: 1,
    method: 'item/tool/requestUserInput',
    params: { ...ofTurn, questions: asked },
  });

  it('is told by the files a change is of, and all it would be allowed with them', () => {
    const request: CodexRequest = {
      id: 1,
      method: 'item/fileChange/requestApproval',
      params: { ...ofTurn, reason: 'outside the folder', grantRoot: '/etc' },
    };
    expect(requestFor(request, (item) => (item === 'item-1' ? ['/etc/hosts'] : []))).toMatchObject({
      kind: 'permission',
      reason: 'outside the folder',
      input: { files: ['/etc/hosts'], andAnythingUnder: '/etc' },
      choices: [{ allows: true }, { id: 'acceptForSession', allows: true }, { allows: false }],
    });
  });

  it('is told by the host it wants to reach, where that is what a command waits for', () => {
    const request: CodexRequest = {
      id: 1,
      method: 'item/commandExecution/requestApproval',
      params: { ...ofTurn, command: 'npm install', networkApprovalContext: { host: 'registry.npmjs.org' } },
    };
    expect(requestFor(request, () => [])).toMatchObject({
      title: 'Codex wants to connect to registry.npmjs.org',
      input: { command: 'npm install' },
    });
  });

  it.each<[string, CodexQuestion[], RequestAnswer, object]>([
    [
      'an option',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: ['SQLite'] } } },
      { store: { answers: ['SQLite'] } },
    ],
    [
      'an option and words beside it',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: ['Postgres'], words: 'with pgvector' } } },
      { store: { answers: ['Postgres', 'user_note: with pgvector'] } },
    ],
    [
      'words and none of the options',
      [question('store', ['SQLite', 'Postgres'])],
      { kind: 'question', answers: { store: { selected: [], words: 'a file' } } },
      { store: { answers: ['None of the above', 'user_note: a file'] } },
    ],
    [
      'words where there are no options',
      [question('name')],
      { kind: 'question', answers: { name: { selected: [], words: 'apack' } } },
      { name: { answers: ['user_note: apack'] } },
    ],
    [
      'an answer to each of two asked in the same words',
      [question('fe', ['React'], { question: 'Which?' }), question('be', ['Koa'], { question: 'Which?' })],
      { kind: 'question', answers: { fe: { selected: ['React'] }, be: { selected: ['Koa'] } } },
      { fe: { answers: ['React'] }, be: { answers: ['Koa'] } },
    ],
  ])('is answered with %s as its own client does', (_, asked, answer, answers) => {
    expect(resultOf(questions(...asked), answer)).toEqual({ answers });
  });

  it('is a form where an answer is a secret, which is asked for apart from the conversation', () => {
    const request = questions(question('token', [], { isSecret: true }), question('region', ['EU', 'US']));
    expect(requestFor(request, () => [])).toEqual({
      kind: 'input',
      title: 'Codex needs something from you',
      fields: [
        { id: 'token', label: 'The token?', secret: true },
        {
          id: 'region',
          label: 'The region?',
          secret: false,
          options: [
            { id: 'EU', label: 'EU' },
            { id: 'US', label: 'US' },
          ],
        },
      ],
    });
    expect(resultOf(request, { kind: 'input', values: { token: 's3cret', region: 'EU' } })).toEqual({
      answers: { token: { answers: ['user_note: s3cret'] }, region: { answers: ['EU'] } },
    });
  });

  it('is nothing to ask of the user where no question is in it', () => {
    expect(answerWithoutAsking(questions(), settings)).toEqual({ answers: {} });
    expect(answerWithoutAsking(questions(question('store')), { ...settings, approvals: 'auto_review' })).toBeUndefined();
  });
});

describe('its sessions', () => {
  it('that it has no more are none to read, and one it is asked to rename is said to be gone', async () => {
    expect(await codexAgent.sessions.read('no-such-thread')).toBeUndefined();
    await expect(codexAgent.sessions.rename('no-such-thread', 'A name')).rejects.toThrow('no rollout found');
  });

  it('are not taken for gone where it is the agent that can not be started', async () => {
    featureSettingsOf('agents').set({ path: ['agents', 'codex'], value: {} });
    await expect(codexAgent.fork(sessionAt('thread-1'), { kept: [], dropped: [] })).rejects.toThrow('A test run starts only the Codex');
  });
});
