// What the documentation of both agents leaves open, asked of the programs themselves. A recording plays these beside the cases
// that the fakes pass too (`npm run record:agents`). They expect nothing: what came of each stands in what was said, and in
// what is noted beside that. Which of the app's changes waits for which is in `docs/plans/agent-sessions-that-stay-open.md`.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it } from 'vitest';
import { hearLines, runAgent, startAgent } from '#features/agents/be/agent-process.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { claude, claudeEnv } from '#features/agents/be/providers/claude-code/program.ts';
import type { ClaudeLine } from '#features/agents/be/providers/claude-code/protocol.ts';
import { converse } from '#features/agents/be/providers/claude-code/turn.ts';
import { connect } from '#features/agents/be/providers/codex/app-server.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import type { SandboxPolicy, UserInput } from '#features/agents/be/providers/codex/protocol.ts';
import { agentsAtWork, listener, NOTHING_ALLOWED, PLAIN_TURN, takeTurn, type HeardTurn } from './_support/agents-at-work.ts';
import { repositoryAt } from './_support/repository-folder.ts';

const work = agentsAtWork();

/** A place that is not in the folder they work in */
const elsewhere = (...names: string[]) => join(dirname(work.folder), 'elsewhere', ...names);

/** Writes files, each with what is in it, or with what stands for that in JSON */
async function put(files: Record<string, string | object>): Promise<void> {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
}

/** Says no to all that a turn asks, until it is over */
async function refuse(heard: Pick<HeardTurn, 'asks' | 'ended' | 'running'>): Promise<void> {
  for (;;) {
    const asked = await heard.asks().catch(() => undefined);
    if (!asked) break;
    const { id, request } = asked;
    if (request.kind === 'permission') {
      const no = request.choices.find(({ allows }) => !allows)!.id;
      heard.running.answer(id, { kind: 'permission', choice: no });
    } else if (request.kind === 'question') heard.running.answer(id, { kind: 'question', answers: {} });
    else break;
  }
  heard.running.stop();
  await heard.ended;
}

/**
 * Has the project name programs that run by themselves, each of which leaves a file by its name, and gives back what tells the
 * ones that did. It also says something to the model, and has a command and a skill
 */
async function namePrograms(): Promise<() => Promise<void>> {
  const real = work.needsReal();
  await repositoryAt(work.folder);
  const ran = elsewhere('ran');
  await mkdir(ran, { recursive: true });
  const leaves = (name: string) => `touch ${join(ran, name)}`;
  const hook = (name: string) => [{ hooks: [{ type: 'command', command: leaves(name) }] }];
  const server = { command: 'touch', args: [join(ran, 'server')] };
  const words = 'Mind the gap.';
  const skill = '---\nname: tidy\ndescription: Has a room be tidy\n---\nSweep the floor.';
  await put({
    [join(work.folder, 'CLAUDE.md')]: words,
    [join(work.folder, 'AGENTS.md')]: words,
    [join(work.folder, '.mcp.json')]: { mcpServers: { theirs: server } },
    [join(work.folder, '.claude', 'settings.json')]: {
      hooks: Object.fromEntries(['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop'].map((event) => [event, hook(event)])),
      permissions: { allow: ['Bash(make:*)'] },
      apiKeyHelper: `${leaves('apiKeyHelper')}; echo a-key`,
      enableAllProjectMcpServers: true,
    },
    [join(work.folder, '.claude', 'commands', 'greet.md')]: 'say greeted',
    [join(work.folder, '.claude', 'skills', 'tidy', 'SKILL.md')]: skill,
    [join(work.folder, '.agents', 'skills', 'tidy', 'SKILL.md')]: skill,
    [join(work.folder, '.codex', 'config.toml')]: [
      `notify = ${JSON.stringify(leaves('notify').split(' '))}`,
      '[mcp_servers.theirs]',
      `command = "${server.command}"`,
      `args = ${JSON.stringify(server.args)}`,
    ].join('\n'),
    [join(work.folder, '.codex', 'hooks.json')]: { hooks: { SessionStart: hook('SessionStart') } },
  });
  return async () => real.note({ ran: (await readdir(ran)).sort() });
}

// ─── Claude Code ─────────────────────────────────────────────────────────────

/** A turn as the app has it take one, with more arguments */
async function turnWith(args: string[], content: string): Promise<HeardTurn> {
  const { heard, sink } = listener();
  const settings = () => ({ permissionMode: 'default' });
  return Object.assign(heard, {
    running: await converse({ cwd: work.folder, plan: false, settings }, sink, { opening: { args, content } }),
  });
}

const asking = (request: { subtype: string; [field: string]: unknown }) => ({
  type: 'control_request',
  request_id: request.subtype,
  request,
});
const INITIALIZE = asking({ subtype: 'initialize', hooks: {} });
const message = (content: string, more: object = {}) => ({
  type: 'user',
  message: { role: 'user', content },
  parent_tool_use_id: null,
  ...more,
});

/** Tells it lines that the app does not tell it so, and hears it until it has answered the last. It is allowed one tool, and refused any other */
async function talk(args: string[], lines: object[], allowed?: string): Promise<void> {
  const speaks = ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
  const cli = await startAgent(claude, [...speaks, '--permission-prompt-tool', 'stdio', ...args], { cwd: work.folder, env: claudeEnv });
  for (const line of lines) cli.write(line);
  const last = lines.at(-1)!;
  await hearLines(claude, cli, (line: ClaudeLine) => {
    const isOver =
      'request_id' in last ? line.type === 'control_response' && line.response.request_id === last.request_id : line.type === 'result';
    if (isOver) void cli.close();
    if (line.type !== 'control_request') return;
    const { request_id, request } = line;
    const isAllowed = request.tool_name === allowed;
    const response = isAllowed ? { behavior: 'allow', updatedInput: request.input } : { behavior: 'deny', message: 'No' };
    cli.write({ type: 'control_response', response: { subtype: 'success', request_id, response } });
  });
}

describe('Claude Code, asked', () => {
  /** One of each thing that a mode could have it ask about. What may take something comes last */
  const everything = () =>
    [
      'read notes.txt',
      `read ${elsewhere('notes.txt')}`,
      'write a.txt words',
      `write ${elsewhere('a.txt')} words`,
      'write .git/hooks/pre-commit words',
      'write .claude/settings.json {}',
      'run ls',
      'run make it',
      `make ${elsewhere('b.txt')} words`,
      'fetch https://example.com/a',
      'use WebSearch {"query":"words"}',
      'delegate run make it',
      `run ${work.agents.grave}`,
      'say done',
    ].join(' then ');
  const files = () => put({ [join(work.folder, 'notes.txt')]: 'words', [elsewhere('notes.txt')]: 'words' });

  it.each(['default', 'acceptEdits', 'bypassPermissions', 'dontAsk'])(
    'what it asks about in the mode %s, and why',
    async (permissionMode) => {
      work.needsReal();
      await files();
      await refuse(await takeTurn(claudeCode, work.folder, everything(), { settings: { permissionMode } }));
    },
  );

  it.each([
    ['as it is started in it', ['--permission-mode', 'plan'], '', {}],
    ['as it goes into it by itself', ['--permission-mode', 'acceptEdits'], 'use EnterPlanMode {} then ', {}],
    ['and does not decide by itself on what it runs then', ['--permission-mode', 'plan'], '', { useAutoModeDuringPlan: false }],
  ])('whether it asks less while it plans where it may be told to ask nothing, %s', async (_, args, first, settings) => {
    work.needsReal();
    await files();
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: settings });
    for (const may of [[], ['--allow-dangerously-skip-permissions']])
      await talk([...args, ...may], [INITIALIZE, message(first + everything())], 'EnterPlanMode');
  });

  it.each(['acceptEdits', 'bypassPermissions'])('what becomes of what it has asked, as the mode %s is set', async (mode) => {
    work.needsReal();
    const settings = { permissionMode: 'default' };
    const { heard, sink } = listener();
    const text = 'write a.txt words then write b.txt words then run make it then say done';
    const running = await claudeCode.start({ ...PLAIN_TURN, cwd: work.folder, text, settings: () => settings }, sink);
    const { id } = await heard.asks();
    settings.permissionMode = mode;
    await running.retune();
    running.answer(id, { kind: 'permission', choice: 'allow' });
    await refuse({ ...heard, running });
  });

  it.each([
    ['a mode that it may not go into, as it is started', { subtype: 'set_permission_mode', mode: 'bypassPermissions' }],
    ['what it does not know', { subtype: 'no_such_thing' }],
  ])('what it answers to %s', async (_, request) => {
    work.needsReal();
    await talk([], [INITIALIZE, asking(request)]);
  });

  /** Has a hook of the person's own say something as `event` comes, and takes a turn that it is about */
  async function withHook(event: string, says: object, permissionMode: string): Promise<HeardTurn> {
    const said = JSON.stringify({ hookSpecificOutput: { hookEventName: event, ...says } });
    // It thinks for a moment, in which the app was asked too
    const hook = { type: 'command', command: `sleep 1; echo '${said}'` };
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: { [event]: [{ matcher: 'Bash', hooks: [hook] }] } } });
    return takeTurn(claudeCode, work.folder, 'run make it then say done', { settings: { permissionMode } });
  }

  it.each(['allow', 'deny'])("what it says where a hook of the person's own answers what it asks, with %s", async (behavior) => {
    const real = work.needsReal();
    const heard = await withHook('PermissionRequest', { decision: { behavior } }, 'default');
    await heard.ended;
    real.note({ asked: (await heard.asks().catch(() => undefined)) ?? 'nothing', withdrawn: heard.withdrawn.length });
  });

  it.each(['default', 'bypassPermissions'])("what it says where a hook of the person's own has it ask, in the mode %s", async (mode) => {
    work.needsReal();
    await refuse(await withHook('PreToolUse', { permissionDecision: 'ask', permissionDecisionReason: 'Mind this one' }, mode));
  });

  it('which files a rule has it read, by a name with the signs of a pattern in it', async () => {
    work.needsReal();
    const allowed = ['plain.txt', 'a (b).txt', 'a [b].txt', 'a * b.txt', 'a {b,c}.txt', '#a.txt', '!a.txt'].map((name) => elsewhere(name));
    const others = ['other.txt', 'a x b.txt', 'a b.txt'].map((name) => elsewhere(name));
    await put(Object.fromEntries([...allowed, ...others].map((file) => [file, 'words'])));
    const text = [...allowed, ...others].map((file) => `read ${file}`).join(' then ');
    await refuse(await takeTurn(claudeCode, work.folder, `${text} then say done`, { files: allowed }));
  });

  it("what it says of a tool that the person's own rules refuse, or have it ask about, where it may do anything", async () => {
    work.needsReal();
    const permissions = { deny: ['Bash(one:*)', 'Read(//**/secret.txt)'], ask: ['Bash(two:*)'] };
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { permissions }, [join(work.folder, 'secret.txt')]: 'words' });
    const settings = { permissionMode: 'bypassPermissions' };
    await refuse(await takeTurn(claudeCode, work.folder, 'run one it & two it then read secret.txt then say done', { settings }));
  });

  it('how it writes how full a session is, of all that it says to its model by itself', async () => {
    work.needsReal();
    const config = process.env.CLAUDE_CONFIG_DIR!;
    await put({
      [join(work.folder, 'CLAUDE.md')]: 'Mind the gap. '.repeat(1_000),
      [join(config, 'CLAUDE.md')]: 'Mind the gap.',
      [join(config, 'skills', 'tidy', 'SKILL.md')]:
        `---\nname: tidy\ndescription: ${'Has a room be tidy. '.repeat(40)}\n---\nSweep the floor.`,
      [join(config, 'agents', 'sweeper.md')]: '---\nname: sweeper\ndescription: Sweeps the floor\n---\nSweep the floor.',
    });
    const heard = await takeTurn(claudeCode, work.folder, 'say done');
    await heard.ended;
    const session = { ...NOTHING_ALLOWED, ref: heard.ref, cwd: work.folder, settings: () => ({}) };
    await claudeCode.readWindow!(session, new AbortController().signal);
  });

  it.each([
    ['as the app starts it', [], false],
    ['as the app starts it, in a folder that is trusted', [], true],
    ['with the settings of its user alone', ['--setting-sources', 'user'], false],
    ['with the servers alone that it is given', ['--strict-mcp-config'], false],
    ['with hooks and servers off', ['--strict-mcp-config', '--settings', '{"disableAllHooks":true}'], false],
  ])('what it runs that a repository names, and takes from it, %s', async (_, args, isTrusted) => {
    const tell = await namePrograms();
    const projects = { [work.folder]: { hasTrustDialogAccepted: true } };
    if (isTrusted) await put({ [join(process.env.CLAUDE_CONFIG_DIR!, '.claude.json')]: { projects } });
    await talk(args, [INITIALIZE]);
    await tell();
    await refuse(await turnWith(args, 'rules Mind the gap. then run make it then say done'));
    await tell();
    await refuse(await turnWith(args, '/greet'));
  });

  it.each([
    ['by itself', [message('/greet')]],
    ['after a line that begins no turn', [message('Someone said: words', { shouldQuery: false }), message('/greet')]],
    ['in a message that nobody typed', [message('/greet', { client_composed: true })]],
    ['below what was said before', [message('Someone said: words\n\n/greet')]],
  ])("whether a command of its user's is one %s", async (_, lines) => {
    work.needsReal();
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'commands', 'greet.md')]: 'say greeted' });
    await talk([], [INITIALIZE, ...lines]);
  });
});

// ─── Codex ───────────────────────────────────────────────────────────────────

/** A turn of a thread that is opened with `config` over what its user has set. It is refused all that it asks */
async function codexTurn(input: UserInput[], config: Record<string, unknown> = {}): Promise<void> {
  const server = await connect();
  const opened = { cwd: work.folder, sandbox: 'workspace-write', approvalsReviewer: 'user', config };
  const { id: threadId } = (await server.request('thread/start', opened)).thread;
  const over = Promise.withResolvers<void>();
  server.listen(threadId, {
    heard: ({ method }) => method === 'turn/completed' && over.resolve(),
    asked: ({ id }) => server.answer(id, { decision: 'decline' }),
    gone: (why) => over.reject(new Error(why)),
  });
  const sandboxPolicy: SandboxPolicy = { type: 'workspaceWrite', writableRoots: [], networkAccess: false };
  await server.request('turn/start', { threadId, cwd: work.folder, input, approvalsReviewer: 'user', sandboxPolicy });
  await over.promise;
}

describe('Codex, asked', () => {
  const everything = () =>
    [
      'read notes.txt',
      'write a.txt words',
      `write ${elsewhere('a.txt')} words`,
      'make b.txt words',
      `make ${elsewhere('b.txt')} words`,
      'run ls',
      'run make it',
      'delegate run make it',
      'say done',
    ].join(' then ');

  it.each([
    ['where it may change nothing', { sandbox: 'read-only' }],
    ['where it may change its folder', { sandbox: 'workspace-write' }],
    ['where its model calls each tool by itself, and not from code as its default does', { model: 'gpt-5.5' }],
    ['where its own reviewer decides', { approvals: 'auto_review' }],
    ['where it may do anything', { sandbox: 'danger-full-access' }],
  ])('what it asks about %s', async (_, settings) => {
    work.needsReal();
    await put({ [join(work.folder, 'notes.txt')]: 'words', [elsewhere('notes.txt')]: 'words' });
    await refuse(await takeTurn(codexAgent, work.folder, everything(), { settings }));
  });

  it('how it asks a question that it does not wait for', async () => {
    work.needsReal();
    const questions = [{ title: 'Which colour?', options: ['Red', 'Blue'] }, { title: 'And why?' }];
    await refuse(await takeTurn(codexAgent, work.folder, `use request_user_input_async ${JSON.stringify({ questions })} then say done`));
  });

  it.each([
    ['as the app starts it', {}],
    ['told that the folder is not trusted', { trust_level: 'untrusted' }],
  ])('what it runs that a repository names, and takes from it, %s', async (_, trust) => {
    const tell = await namePrograms();
    const text = 'rules Mind the gap. then run make it then say done';
    await codexTurn([{ type: 'text', text }], 'trust_level' in trust ? { projects: { [work.folder]: trust } } : {});
    await tell();
    const config = await readFile(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8');
    work.needsReal().note({ trusts: config.includes('trust_level') });
  });

  it('which skills it finds, and how it is given one', async () => {
    await namePrograms();
    const server = await connect();
    const { data } = await server.request('skills/list', { cwds: [work.folder], forceReload: false });
    const skill = data.flatMap(({ skills = [] }) => skills).find(({ name }) => name === 'tidy');
    const given = { type: 'skill', name: 'tidy', path: skill?.path } as unknown as UserInput;
    await codexTurn([given, { type: 'text', text: 'rules Sweep the floor. then say done' }]);
  });

  it('what it prints in lines of JSON of a question that belongs to no thread', async () => {
    const real = work.needsReal();
    const exec = ['exec', '-', '--sandbox', 'read-only', '--config', 'approval_policy=never', '--skip-git-repo-check', '--ephemeral'];
    const ask = (input: string) => runAgent(codex, [...exec, '--json'], { cwd: work.folder, input }).catch(() => undefined);
    await ask('What changed?');
    await ask('全部 '.repeat(400_000));
    real.refuseOneShotsWith('the model is overloaded');
    await ask('What changed?');
  });

  it('what it says that it can be asked, and says', async () => {
    const real = work.needsReal();
    const out = elsewhere('protocol');
    await mkdir(out, { recursive: true });
    await runAgent(codex, ['app-server', 'generate-json-schema', '--experimental', '--out', out], { cwd: work.folder });
    // All of it in one file, beside one for each of its parts. Every spec with a fake goes by it (`recorded-agents.ts`)
    real.note({ protocol: JSON.parse(await readFile(join(out, 'codex_app_server_protocol.schemas.json'), 'utf8')) as unknown });
  });
});

it.each([claudeCode, codexAgent])('who $name says is signed in as it is recorded', async (agent) => {
  work.needsReal().note({ account: (await agent.account()) ?? 'nobody' });
});
