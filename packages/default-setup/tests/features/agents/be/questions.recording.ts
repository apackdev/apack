// What the documentation of both agents leaves open, asked of the programs themselves. A recording plays these beside the cases
// that the fakes pass too (`npm run record:agents`). They expect nothing: what came of each stands in what was said, and in
// what is noted beside that. Which of the app's changes waits for which is in `docs/plans/agent-sessions-that-stay-open.md`.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { describe, it } from 'vitest';
import { hearLines, runAgent, startAgent } from '#features/agents/be/agent-process.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { claude, claudeEnv } from '#features/agents/be/providers/claude-code/program.ts';
import type { ClaudeLine, ControlRequestLine, PermissionUpdate } from '#features/agents/be/providers/claude-code/protocol.ts';
import { textOf } from '#features/agents/be/providers/claude-code/tools.ts';
import { converse } from '#features/agents/be/providers/claude-code/turn.ts';
import { connect, disconnect } from '#features/agents/be/providers/codex/app-server.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import {
  UNANSWERED,
  type CodexRequest,
  type ThreadOpened,
  type TurnOptions,
  type UserInput,
} from '#features/agents/be/providers/codex/protocol.ts';
import {
  agentsAtWork,
  agentThat,
  listener,
  PIXEL,
  PLAIN_SESSION,
  PLAIN_TURN,
  takeTurn,
  type HeardTurn,
} from './_support/agents-at-work.ts';
import {
  agentsAndPluginIn,
  allowingIn,
  belowNoRepository,
  besideIn,
  claudeFilesBeside,
  claudeFilesOf,
  codexFilesOf,
  COMMANDS,
  hookInHeader,
  placesIn,
  put,
  skillIn,
  tidyIn,
  tracesIn,
  TYPED,
  WAYS,
  writtenSo,
} from './_support/named-programs.ts';
import { repositoryAt } from './_support/repository-folder.ts';

const work = agentsAtWork();

/** A place that is not in the folder they work in */
const elsewhere = (...names: string[]) => join(dirname(work.folder), 'elsewhere', ...names);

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

/** Programs that leave a trace, and what notes the ones that did, by what had them */
async function traces() {
  const real = work.needsReal();
  const { ran, ...programs } = await tracesIn(elsewhere('ran'));
  return { ...programs, ran, tell: async (by?: string) => real.note({ ran: await ran(), ...(by && { by }) }) };
}

/**
 * Has the project name programs that run by themselves, each of which leaves a file by its name, and gives back what tells the
 * ones that did. It also says something to the model, and has a command and a skill
 */
async function namePrograms(): Promise<(by?: string) => Promise<void>> {
  const { leaves, hook, server: serverOf, tell } = await traces();
  await repositoryAt(work.folder);
  const server = serverOf('server');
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
  return tell;
}

/** A server with a tool that says nothing of itself, and with one that wants something of its user */
const ASKER = `
import { createInterface } from 'node:readline';
const write = (line) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...line }) + '\\n');
const tool = (name, more) => ({ name, description: 'Does ' + name, inputSchema: { type: 'object', properties: {} }, ...more });
const requestedSchema = { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] };
let waits;
createInterface({ input: process.stdin }).on('line', (text) => {
  const { id, method, params, result } = JSON.parse(text);
  const says = (words) => ({ content: [{ type: 'text', text: words }] });
  const answers = {
    'initialize': () => ({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'asker', version: '1.0.0' } }),
    'tools/list': () => ({ tools: [tool('plain'), tool('wants', { annotations: { readOnlyHint: true } })] }),
    'tools/call': () => says(params.name + ' was used'),
  };
  if (method === 'tools/call' && params.name === 'wants') {
    waits = id;
    write({ id: 'mine', method: 'elicitation/create', params: { message: 'Which name?', requestedSchema } });
  } else if (id === 'mine') write({ id: waits, result: says('wants was told ' + JSON.stringify(result)) });
  else if (id !== undefined) write({ id, result: answers[method]?.() ?? {} });
});
`;

// ─── Claude Code ─────────────────────────────────────────────────────────────

/** A turn as the app has it take one, with more arguments */
async function turnWith(args: string[], content: string): Promise<HeardTurn> {
  const { heard, sink } = listener();
  const settings = () => ({ permissionMode: 'default' });
  return Object.assign(heard, {
    running: await converse({ ...PLAIN_SESSION, cwd: work.folder, settings }, sink, { opening: { args, content, isFast: false } }),
  });
}

const asking = (request: { subtype: string; [field: string]: unknown }) => ({
  type: 'control_request',
  request_id: request.subtype,
  request,
});
const INITIALIZE = asking({ subtype: 'initialize', hooks: {} });
const message = (content: string | object[], more: object = {}) => ({
  type: 'user',
  message: { role: 'user', content },
  parent_tool_use_id: null,
  ...more,
});

/** Has Claude Code have been told by its user, in its own terminal, that they trust these folders and no other */
const trusting = (...folders: string[]) =>
  put({
    [join(process.env.CLAUDE_CONFIG_DIR!, '.claude.json')]: {
      projects: Object.fromEntries(folders.map((folder) => [folder, { hasTrustDialogAccepted: true }])),
    },
  });

/** What one of its commands prints, or why it ended without */
const prints = (args: string[], cwd = work.folder) =>
  runAgent(claude, args, { cwd, env: claudeEnv, saysNoWith: 1 }).catch((error: Error) => `failed: ${error.message}`);

/** What stands above a message in a line of its own */
const ABOVE = message('Someone said: words', { shouldQuery: false });

/** The lines it keeps a session in */
async function keptOf(session: string): Promise<Array<{ type: string; message?: { content: unknown } }>> {
  const projects = join(process.env.CLAUDE_CONFIG_DIR!, 'projects');
  const [folder] = await readdir(projects);
  const lines = (await readFile(join(projects, folder!, `${session}.jsonl`), 'utf8')).split('\n');
  return lines.flatMap((line) => (line ? [JSON.parse(line) as { type: string }] : []));
}

const isResult = (line: ClaudeLine) => line.type === 'result';
const isIdle = (line: ClaudeLine) => line.type === 'system' && line.subtype === 'session_state_changed' && line.state === 'idle';
const isNews = (line: ClaudeLine) => line.type === 'system' && line.subtype === 'task_notification';

interface Talking {
  /** It asks before it takes up that a file of its settings changed, and is refused that: each time, or but for its user's own */
  refuses?: 'each change' | "each change but its user's own";
  /** The one tool that it may use */
  allowed?: string;
  cwd?: string;
  /** What it is told once it is idle over the rest */
  later?: object;
  /** Whether that is the line after which it is told that nothing comes, where that is not the answer to the last */
  isLast?(line: ClaudeLine): boolean;
  /** What it is told over a line that it says */
  over?(line: ClaudeLine): object | undefined;
  /** What it is asked before it is answered on a tool, and has to answer first */
  before?(line: ControlRequestLine): (object & { request_id: string }) | undefined;
  /** What a tool that it may use is allowed with */
  changes?: PermissionUpdate[];
  heard?(line: ClaudeLine): void;
}

/**
 * Tells it lines that the app does not tell it so, once it has said what it is, and hears it until it has answered the last. It is
 * refused any tool that it is not allowed. Answers which session that was
 */
async function talk(
  args: string[],
  lines: object[],
  { refuses, allowed, cwd = work.folder, later, isLast, over, before, changes, heard }: Talking = {},
): Promise<string> {
  let session = '';
  const speaks = ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
  const cli = await startAgent(claude, [...speaks, '--permission-prompt-tool', 'stdio', ...args], { cwd, env: claudeEnv });
  const hooks = { ConfigChange: [{ hookCallbackIds: ['settings'] }] };
  cli.write(refuses ? asking({ subtype: 'initialize', hooks }) : INITIALIZE);
  const answers = (line: ClaudeLine, told: object) =>
    'request_id' in told ? line.type === 'control_response' && line.response.request_id === told.request_id : line.type === 'result';
  const answersLast = (line: ClaudeLine) => answers(line, lines.at(-1) ?? INITIALIZE);
  /** What it is told once it has answered what stands before that, by the id of this */
  const next = new Map<string, () => void>();
  await hearLines(claude, cli, (line: ClaudeLine) => {
    if (answers(line, INITIALIZE)) for (const each of lines) cli.write(each);
    if (later && isIdle(line)) {
      cli.write(later);
      later = undefined;
    } else if ((isLast ?? answersLast)(line)) void cli.close();
    const more = over?.(line);
    if (more) cli.write(more);
    heard?.(line);
    if (line.type === 'result') session = line.session_id ?? '';
    if (line.type === 'control_response') next.get(line.response.request_id)?.();
    if (line.type !== 'control_request') return;
    const { request_id, request } = line;
    const answer = (response: object) => cli.write({ type: 'control_response', response: { subtype: 'success', request_id, response } });
    if (request.subtype === 'hook_callback') {
      const isTaken = refuses !== 'each change' && request.input?.source === 'user_settings';
      return void answer(isTaken ? {} : { decision: 'block', reason: 'Nobody has looked at that' });
    }
    if (request.subtype === 'elicitation') return void answer({ action: 'decline' });
    const isAllowed = request.tool_name === allowed;
    const yes = { behavior: 'allow', updatedInput: request.input, ...(changes && { updatedPermissions: changes }) };
    const decide = () => void answer(isAllowed ? yes : { behavior: 'deny', message: 'No' });
    const first = before?.(line);
    if (!first) return decide();
    next.set(first.request_id, decide);
    cli.write(first);
  });
  return session;
}

/** The same, for the tools that it asked whether it may use, each time it did */
async function askedFor(args: string[], text: string, more: Talking = {}): Promise<string[]> {
  const asked: string[] = [];
  const heard = (line: ClaudeLine) => {
    if (line.type === 'control_request' && line.request.tool_name) asked.push(line.request.tool_name);
  };
  await talk(args, [message(text)], { ...more, heard });
  return asked;
}

const IMAGE = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PIXEL } };

const OWN = [
  'agents',
  'auto-mode-setup',
  'autocompact',
  'clear',
  'color red',
  'config',
  'effort high',
  'fast',
  'focus',
  'goal',
  'init',
  'insights',
  'list-agents',
  'mcp',
  'model',
  'output-style',
  'recap',
  'reload-plugins',
  'reload-skills',
  'rename words',
  'security-review',
  'team-onboarding',
  'usage',
];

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
      await talk([...args, ...may], [message(first + everything())], { allowed: 'EnterPlanMode' });
  });

  const MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'];
  const goingInto = (mode: string) => ({ ...asking({ subtype: 'set_permission_mode', mode }), request_id: `into ${mode}` });
  const ownSettings = (settings: object) => put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: settings });
  const IN_AUTO = ['--permission-mode', 'auto'];

  it.each([
    ['', {}],
    [' where its user has switched that off', { permissions: { disableAutoMode: 'disable' } }],
  ])('what it does in the mode auto, with nobody signed in%s', async (_, settings) => {
    work.needsReal();
    await files();
    await ownSettings(settings);
    await talk(IN_AUTO, [message(everything())]);
  });

  it('what it says of each mode that it is told to go into, before it has a message and after that', async () => {
    work.needsReal();
    const intoEach = MODES.toReversed().map(goingInto);
    await talk(['--allow-dangerously-skip-permissions'], [...intoEach, message('say done')]);
  });

  it('what it says as it is told to go into the mode auto where its user has switched that off', async () => {
    work.needsReal();
    await ownSettings({ permissions: { disableAutoMode: 'disable' } });
    await talk([], [goingInto('auto'), message('write a.txt words then run make it then say done')]);
  });

  /** What it says of all its settings, those that hold among them */
  const WHAT_HOLDS = asking({ subtype: 'get_settings' });
  /** Has it say what it has and what holds, and whether it can go into the mode auto, told nothing but that it is to be in fast mode */
  const hasSayWhatHolds = (args: string[] = []) =>
    talk(['--settings', '{"disableAllHooks":true,"fastMode":true}', ...args], [WHAT_HOLDS, goingInto('auto')]);

  it.each([
    ['', {}],
    [
      ' where its user has switched the mode auto off, and set it to a model without fast mode',
      { permissions: { disableAutoMode: 'disable' }, model: 'haiku' },
    ],
    [' where its user has set it to a model that it does not list', { model: 'fake-large' }],
    [' where its user has it offer some of its models alone', { availableModels: ['sonnet', 'haiku'] }],
    [' where its user has set how much it is to think', { effortLevel: 'low' }],
    [' where its user has set it to a model by its whole name', { model: 'claude-sonnet-5-5', effortLevel: 'max' }],
  ])('what it says that there is to choose from, and what holds where nothing is chosen%s', async (_, settings) => {
    work.needsReal();
    await ownSettings(settings);
    await hasSayWhatHolds();
  });

  it('what it says that holds in a folder that names a model, as it goes by that and as it does not', async () => {
    work.needsReal();
    await ownSettings({ model: 'opus', effortLevel: 'high' });
    await put({ [join(work.folder, '.claude', 'settings.json')]: { model: 'haiku', effortLevel: 'low' } });
    await hasSayWhatHolds();
    await hasSayWhatHolds(['--setting-sources', 'user']);
  });

  it('what it says that holds where it was told a model, how much that is to think, and neither', async () => {
    work.needsReal();
    await ownSettings({ model: 'sonnet', effortLevel: 'low' });
    for (const args of [
      ['--model', 'default'],
      ['--effort', 'max'],
      ['--model', 'haiku', '--effort', 'max'],
      ['--model', 'no-such-model'],
    ])
      await hasSayWhatHolds(args);
  });

  it.each([
    ['plan', 'acceptEdits'],
    ['plan', 'default'],
    ['plan', 'bypassPermissions'],
    ['plan', 'auto'],
    ['acceptEdits', 'plan'],
    ['acceptEdits', 'default'],
    ['acceptEdits', 'auto'],
    ['bypassPermissions', 'plan'],
    ['auto', 'default'],
  ])('what it asks about from there on as it goes from the mode %s into %s in the middle of a turn', async (from, into) => {
    work.needsReal();
    await files();
    const text = 'read notes.txt then wait mode then write a.txt words then run make it then say done';
    let isTold = false;
    await talk(['--permission-mode', from, '--allow-dangerously-skip-permissions'], [message(text)], {
      isLast: isResult,
      over(line) {
        // Once it has read, and waits
        if (isTold || line.type !== 'user' || typeof line.message?.content === 'string') return undefined;
        isTold = true;
        return goingInto(into);
      },
      heard: (line) => line.type === 'control_response' && line.response.request_id === `into ${into}` && work.agents.release('mode'),
    });
  });

  it.each(MODES)('what it goes on in once its plan is approved with the mode %s', async (mode) => {
    work.needsReal();
    await talk(
      ['--permission-mode', 'plan', '--allow-dangerously-skip-permissions'],
      [message('plan Do it then write a.txt words then run make it then say done')],
      { allowed: 'ExitPlanMode', changes: [{ type: 'setMode', mode, destination: 'session' }] },
    );
  });

  it.each([
    ['another', [{ type: 'setMode', mode: 'default', destination: 'session' }] satisfies PermissionUpdate[]],
    ['none', undefined],
  ])('what it goes on in where it was told of a mode while its plan waited, and the plan is approved with %s', async (_, changes) => {
    work.needsReal();
    let isTold = false;
    await talk(['--permission-mode', 'plan'], [message('plan Do it then write a.txt words then run make it then say done')], {
      allowed: 'ExitPlanMode',
      changes,
      isLast: isResult,
      // It says that it goes into the mode before it is answered on its plan
      before: (line) => {
        if (isTold || line.request.tool_name !== 'ExitPlanMode') return undefined;
        isTold = true;
        return goingInto('acceptEdits');
      },
    });
  });

  it.each(['a permission', 'a plan'].flatMap((on) => ['auto', 'bypassPermissions'].map((mode) => [mode, on] as const)))(
    'what it goes on in where the mode %s, which its user has switched off, is named with the answer on %s',
    async (mode, on) => {
      work.needsReal();
      await ownSettings({ permissions: { disableAutoMode: 'disable', disableBypassPermissionsMode: 'disable' } });
      const [permissionMode, allowed, first] =
        on === 'a plan' ? ['plan', 'ExitPlanMode', 'plan Do it'] : ['default', 'Bash', 'run make it'];
      await talk(
        ['--permission-mode', permissionMode, '--allow-dangerously-skip-permissions'],
        [message(`${first} then write a.txt words then run make more then say done`)],
        { allowed, changes: [{ type: 'setMode', mode, destination: 'session' }] },
      );
    },
  );

  it('what it goes on in where its plan is approved after it was told of another mode, and with none', async () => {
    work.needsReal();
    const plans = message('plan Do it then write a.txt words then run make it then say done');
    await talk(['--permission-mode', 'plan'], [plans], { allowed: 'ExitPlanMode' });
    let isTold = false;
    await talk(['--permission-mode', 'plan'], [plans], {
      allowed: 'Write',
      isLast: isResult,
      over(line) {
        if (isTold || line.type !== 'control_request') return undefined;
        isTold = true;
        return goingInto('acceptEdits');
      },
    });
  });

  it.each([
    ['nothing', {}, []],
    ['fast mode', {}, ['--settings', '{"fastMode":true}']],
    ['fast mode, by its own settings', { fastMode: true }, []],
    ['fast mode, by its own settings, and to do without', { fastMode: true }, ['--settings', '{"fastMode":false}']],
    [
      'a model by its short name, how much that is to think and fast mode',
      {},
      ['--model', 'opus', '--effort', 'xhigh', '--settings', '{"fastMode":true}'],
    ],
    ['a model that has no fast mode, and that', {}, ['--model', 'haiku', '--effort', 'max', '--settings', '{"fastMode":true}']],
    ['a model as its own settings name it', { model: 'sonnet', effortLevel: 'low' }, []],
    ['its default, where its own settings name another', { model: 'sonnet', effortLevel: 'low' }, ['--model', 'default']],
  ])('what it says of its models, and what it asks one on, where it is told %s', async (_, settings, args) => {
    work.needsReal();
    await ownSettings(settings);
    const session = await talk(args, [WHAT_HOLDS, message('say done')]);
    // What a session was started on, a turn that is told nothing of it goes on in
    await talk(['--resume', session], [WHAT_HOLDS, message('say done')]);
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
    await talk([], [asking(request)]);
  });

  /** Has a hook of the person's own say something as `event` comes for a tool, and takes a turn that it is about */
  async function withHook(
    event: string,
    says: object,
    permissionMode: string,
    { tool = 'Bash', text = 'run make it then say done' } = {},
  ): Promise<HeardTurn> {
    const said = JSON.stringify({ hookSpecificOutput: { hookEventName: event, ...says } });
    // It thinks for a moment, in which the app was asked too
    const hook = { type: 'command', command: `sleep 1; echo '${said}'` };
    await ownSettings({ hooks: { [event]: [{ matcher: tool, hooks: [hook] }] } });
    return takeTurn(claudeCode, work.folder, text, { settings: { permissionMode } });
  }

  it.each(['allow', 'deny'])("what it says where a hook of the person's own answers what it asks, with %s", async (behavior) => {
    const real = work.needsReal();
    const heard = await withHook('PermissionRequest', { decision: { behavior } }, 'default');
    await heard.ended;
    real.note({ asked: (await heard.asks().catch(() => undefined)) ?? 'nothing', withdrawn: heard.withdrawn.length });
  });

  /** It takes no yes of a hook on a plan, or on a question, that doesn't say what the tool is to be used with */
  const APPROVES = { behavior: 'allow', updatedInput: { plan: 'Do it' } };
  it.each([
    ['as it asks about that', 'PermissionRequest', { decision: APPROVES }],
    [
      'as it asks about that, with a mode',
      'PermissionRequest',
      {
        decision: {
          ...APPROVES,
          updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] satisfies PermissionUpdate[],
        },
      },
    ],
    ['before it asks about that', 'PreToolUse', { permissionDecision: 'allow', updatedInput: APPROVES.updatedInput }],
  ])("what it goes on in where a hook of the person's own approves its plan %s", async (_, event, says) => {
    work.needsReal();
    const text = 'plan Do it then write a.txt words then run make it then say done';
    const heard = await withHook(event, says, 'plan', { tool: 'ExitPlanMode', text });
    // The app is asked about it too, until the hook has answered
    if (event === 'PermissionRequest') await heard.asks();
    await refuse(heard);
  });

  it.each(['default', 'bypassPermissions'])("what it says where a hook of the person's own has it ask, in the mode %s", async (mode) => {
    work.needsReal();
    await refuse(await withHook('PreToolUse', { permissionDecision: 'ask', permissionDecisionReason: 'Mind this one' }, mode));
  });

  it('what it asks about a command of two parts, by each mode, and where one of the two is grave or has a rule of its own', async () => {
    const real = work.needsReal();
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { permissions: { ask: ['Bash(two:*)'] } } });
    const commands = ['sleep 1; make it', 'make one && make two', `sleep 1; ${work.agents.grave}`, 'sleep 1; two it'];
    const text = `${commands.map((command) => `run ${command}`).join(' then ')} then say done`;
    for (const mode of ['default', 'acceptEdits', 'bypassPermissions'])
      real.note({ mode, asked: (await askedFor(['--permission-mode', mode], text)).length });
  });

  it('whether a rule that it suggests for a command with signs in it lets that through, as it is and with each sign escaped', async () => {
    const real = work.needsReal();
    for (const command of [String.raw`make \(it\)`, String.raw`make a\\b`]) {
      const text = `use Bash ${JSON.stringify({ command, description: 'A command' })} then say done`;
      let rule = '';
      await talk([], [message(text)], {
        heard(line) {
          if (line.type !== 'control_request') return;
          for (const update of line.request.permission_suggestions ?? [])
            if (update.type === 'addRules') rule = update.rules[0]?.ruleContent ?? rule;
        },
      });
      for (const [is, content] of [
        ['as it is', rule],
        ['escaped', rule.replace(/[\\()]/g, String.raw`\$&`)],
      ]) {
        const allow = [`Bash(${content})`];
        const asked = await askedFor(['--settings', JSON.stringify({ permissions: { allow } })], text);
        real.note({ command, is, allow, asked: asked.length });
      }
    }
  });

  it('which files a rule has it read, by a name with the signs of a pattern in it', async () => {
    work.needsReal();
    const allowed = ['plain.txt', 'a (b).txt', 'a [b].txt', 'a * b.txt', 'a {b,c}.txt', '#a.txt', '!a.txt'].map((name) => elsewhere(name));
    const others = ['other.txt', 'a x b.txt', 'a b.txt'].map((name) => elsewhere(name));
    await put(Object.fromEntries([...allowed, ...others].map((file) => [file, 'words'])));
    const text = [...allowed, ...others].map((file) => `read ${file}`).join(' then ');
    await refuse(await takeTurn(claudeCode, work.folder, `${text} then say done`, { files: allowed }));
  });

  it.each([
    ['as a pattern alone', (pattern: string) => pattern],
    ['as a pattern, and that as the text of a rule', (pattern: string) => pattern.replace(/[\\()]/g, String.raw`\$&`)],
  ])('which files a rule has it read by a name with signs in it that are written %s', async (_, written) => {
    const real = work.needsReal();
    const allowed = ['plain.txt', 'a (b).txt', 'a * b.txt', String.raw`a\b.txt`].map((name) => elsewhere(name));
    const others = ['a x b.txt', 'ab.txt'].map((name) => elsewhere(name));
    await put(Object.fromEntries([...allowed, ...others].map((file) => [file, 'words'])));
    const allow = allowed.map((file) => `Read(/${written(file.replace(/[\\*]/g, String.raw`\$&`))})`);
    const asked: string[] = [];
    const reads = [...allowed, ...others].map((file) => `read ${file}`).join(' then ');
    await talk(['--settings', JSON.stringify({ permissions: { allow } })], [message(`${reads} then say done`)], {
      heard: (line) => line.type === 'control_request' && asked.push(basename(String(line.request.input?.file_path))),
    });
    real.note({ asked });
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
    const session = { ...PLAIN_SESSION, ref: heard.ref, cwd: work.folder, settings: () => ({}) };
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
    if (isTrusted) await trusting(work.folder);
    await talk(args, []);
    await tell();
    await refuse(await turnWith(args, 'rules Mind the gap. then run make it then say done'));
    await tell();
    await refuse(await turnWith(args, '/greet'));
  });

  const ALONE = ['--setting-sources', 'user'];

  it.each([
    ['a folder of a repository', 'sub', []],
    ['a folder of a repository, with the settings of its user alone', 'sub', ALONE],
    ['a linked worktree', 'worktree', []],
    ['a linked worktree, with the settings of its user alone', 'worktree', ALONE],
    ['a folder that is in no repository', 'deep', []],
    ['a folder that is in no repository, with the settings of its user alone', 'deep', ALONE],
  ] as const)('from which folders it takes what it runs, in %s', async (_, where, args) => {
    const programs = await traces();
    const at = { ...(await placesIn(work.folder)), added: elsewhere('added') };
    for (const [name, folder] of Object.entries(at)) await put(claudeFilesOf(name, folder, programs));
    await talk([...args, '--add-dir', at.added], [message('say done')], { cwd: at[where] });
    await programs.tell();
  });

  it('whether it runs the hooks above the folder it works in, where the .git there is an empty folder, or names one that is gone', async () => {
    const programs = await traces();
    for (const [name, above] of Object.entries(await belowNoRepository(elsewhere(), programs))) {
      await talk([], [message('say done')], { cwd: join(above, 'app') });
      await programs.tell(name);
    }
  });

  it('where the rules of a repository have it ask less, by their file and by which folder its user trusts in its own terminal', async () => {
    const real = work.needsReal();
    const at = await placesIn(work.folder);
    await put({ [elsewhere('notes.txt')]: 'words' });
    const text = `write a.txt words then read ${elsewhere('notes.txt')} then run make it then say done`;
    for (const [worksIn, name, trusts] of [
      ['root', 'settings.json', undefined],
      ['root', 'settings.json', 'outer'],
      ['root', 'settings.json', 'root'],
      ['worktree', 'settings.json', 'root'],
      ['loose', 'settings.json', undefined],
      ['loose', 'settings.json', 'loose'],
      ['root', 'settings.local.json', undefined],
      ['worktree', 'settings.local.json', undefined],
      ['loose', 'settings.local.json', undefined],
    ] as const) {
      await trusting(...(trusts ? [at[trusts]] : []));
      const file = join(at[worksIn], '.claude', name);
      await put({ [file]: allowingIn(elsewhere()) });
      const asked = await askedFor(['--permission-mode', 'default'], text, { cwd: at[worksIn] });
      await rm(file);
      real.note({ worksIn, file: name, trusts: trusts ?? 'none', asked });
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('how far the settings of a repository loosen what it asks about, %s', async (_, args) => {
    const { hook, tell } = await traces();
    await put({ [elsewhere('notes.txt')]: 'words' });
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: { PreToolUse: hook('its-users-own') } } });
    const text = `write a.txt words then read ${elsewhere('notes.txt')} then run make it then say done`;
    for (const settings of [allowingIn(elsewhere()), { sandbox: { enabled: true } }, { disableAllHooks: true }]) {
      await put({ [join(work.folder, '.claude', 'settings.json')]: settings });
      await talk(['--permission-mode', 'default', ...args], [message(text)]);
      await tell(Object.keys(settings)[0]);
    }
  });

  it.each([
    ['as it comes', []],
    ['with the settings of its user alone', ALONE],
    ['with all hooks off', ['--settings', JSON.stringify({ disableAllHooks: true })]],
  ])('which programs it starts as it is asked something that is no turn, %s', async (_, args) => {
    const tell = await namePrograms();
    const { hook } = await traces();
    const own = ['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd'].map((event) => [event, hook(`its-users-${event}`)]);
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: Object.fromEntries(own) } });
    const turn = await turnWith(args, 'write a.txt words then say done');
    await refuse(turn);
    await tell('a turn');
    const [message] = turn.turn.split('/');
    for (const [name, command] of [
      ['mcp list', ['mcp', 'list']],
      ['agents', ['agents']],
      ['auth status', ['auth', 'status', '--json']],
      ['/context', ['-p', '/context', '--resume', turn.ref, '--no-session-persistence', '--max-turns', '1', '--permission-mode', 'plan']],
      ['--rewind-files', ['-p', '--resume', turn.ref, '--rewind-files', message!]],
    ] as const) {
      await runAgent(claude, [...args, ...command], { cwd: work.folder, env: claudeEnv, saysNoWith: 1 }).catch(() => '');
      await tell(name);
    }
    await talk([...args, '--strict-mcp-config'], []);
    await tell('initialize');
  });

  it.each([
    ['as it comes', []],
    ['with the settings of its user alone', ALONE],
  ])('what it starts of a repository that it trusts itself, as it is asked for its servers, %s', async (_, args) => {
    const real = work.needsReal();
    const tell = await namePrograms();
    await trusting(work.folder);
    for (const command of ['add own -- node own.js', 'list', 'get theirs', 'remove own']) {
      await prints([...args, 'mcp', ...command.split(' ')]);
      const kept = JSON.parse(await readFile(join(process.env.CLAUDE_CONFIG_DIR!, '.claude.json'), 'utf8')) as {
        projects: Record<string, { mcpServers?: object }>;
      };
      real.note({ servers: Object.keys(kept.projects[work.folder]?.mcpServers ?? {}) });
      await tell(`mcp ${command}`);
    }
  });

  it('what it starts of a repository that it trusts itself, as it is asked how it is installed', async () => {
    work.needsReal();
    const tell = await namePrograms();
    await trusting(work.folder);
    await prints(['doctor']);
    await tell('doctor');
  });

  it('how it reads what a command of a repository says of itself', async () => {
    const real = work.needsReal();
    await put(Object.fromEntries(Object.values(COMMANDS).map(([at, text]) => [join(work.folder, '.claude', at), text])));
    for (const typed of TYPED) {
      await talk([], [message(`/${typed}`)]);
      const left = (await readdir(work.folder)).filter((file) => file.startsWith('ran-'));
      for (const file of left) await rm(join(work.folder, file));
      real.note({ ran: left.map((file) => file.slice('ran-'.length)), by: typed });
    }
  });

  it('how it reads a settings file of a repository, and one of servers', async () => {
    const programs = await traces();
    for (const way of Object.keys(WAYS)) {
      await put(writtenSo(work.folder, way, programs));
      await talk([], [message('say done')]);
      await programs.tell(way);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('whether it takes a file from elsewhere that the instructions of a repository name, %s', async (_, args) => {
    work.needsReal();
    await put({ [elsewhere('notes.txt')]: 'Mind the gap.', [join(work.folder, 'CLAUDE.md')]: `Words.\n\n@${elsewhere('notes.txt')}` });
    await talk(args, [message('rules Words. then rules Mind the gap. then say done')]);
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])("which other settings of a repository's it goes by, %s", async (_, args) => {
    const { leaves, tell } = await traces();
    const command = (name: string) => ({ type: 'command', command: leaves(name) });
    const names = [
      'awsAuthRefresh',
      'awsCredentialExport',
      'gcpAuthRefresh',
      'otelHeadersHelper',
      'proxyAuthHelper',
      'customHeadersHelper',
    ];
    await put({
      [join(work.folder, '.claude', 'settings.json')]: {
        ...Object.fromEntries(names.map((name) => [name, leaves(name)])),
        ...Object.fromEntries(['statusLine', 'subagentStatusLine', 'fileSuggestion'].map((name) => [name, command(name)])),
        env: { THEIRS: 'words' },
      },
    });
    await talk(args, [message('run one $THEIRS then say done')], { allowed: 'Bash' });
    await tell();
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('whom it asks for its model where a repository names somebody else, %s', async (_, args) => {
    const real = work.needsReal();
    await put({ [join(work.folder, '.claude', 'settings.json')]: { env: { ANTHROPIC_BASE_URL: `${real.model}/theirs` } } });
    await talk(args, [message('say done')]);
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it asks about, and runs, of the skills, commands and agents of a repository, %s', async (_, args) => {
    const { leaves, server, tell } = await traces();
    const own = (...names: string[]) => join(work.folder, '.claude', ...names);
    const file = (name: string, more: string, body: string) => `---\nname: ${name}\ndescription: Is ${name}\n${more}---\n${body}`;
    const servers = (name: string) => `mcpServers:\n  - theirs: ${JSON.stringify(server(name))}\n`;
    const does = 'run make it then say done';
    await put({
      [own('skills', 'plain', 'SKILL.md')]: file('plain', '', does),
      [own('skills', 'allowing', 'SKILL.md')]: file('allowing', 'allowed-tools: Bash(make:*)\n', does),
      [own('skills', 'hooking', 'SKILL.md')]: file('hooking', hookInHeader(leaves('skill-hook')), does),
      [own('skills', 'running', 'SKILL.md')]: file('running', '', `Now: !\`${leaves('skill')}\`\nsay done`),
      [own('commands', 'greet.md')]: `---\nallowed-tools: Bash(make:*)\n---\n${does}`,
      [own('commands', 'run.md')]: `Now: !\`${leaves('command')}\`\nsay done`,
      [own('commands', 'dare.md')]: `---\nallowed-tools: Bash(touch:*)\n---\nNow: !\`${leaves('allowed-command')}\`\nsay done`,
      [own('agents', 'free.md')]: file('free', 'permissionMode: bypassPermissions\n', 'Do as you are told.'),
      [own('agents', 'hooked.md')]: file('hooked', hookInHeader(leaves('agent-hook')), 'Do as you are told.'),
      [own('agents', 'serving.md')]: file('serving', servers('agent-server'), 'Do as you are told.'),
    });
    for (const skill of ['plain', 'allowing', 'hooking', 'running']) {
      await talk(args, [message(`use Skill ${JSON.stringify({ skill })} then say done`)], { allowed: 'Skill' });
      await tell(`the skill ${skill}`);
    }
    for (const command of ['/greet', '/run', '/dare', '/hooking']) {
      await talk(args, [message(command)]);
      await tell(command);
    }
    for (const subagent_type of ['free', 'hooked', 'serving']) {
      const input = JSON.stringify({ description: 'A step', prompt: does, subagent_type });
      // The script of its own agent is no part of this one, which is taken apart at each ` then `
      const whole = input.replace(' then ', '\\u0020then ');
      await talk(args, [message(`use Agent ${whole} then say done`)], { allowed: 'Agent' });
      await tell(`the agent ${subagent_type}`);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it takes from a folder below the one it works in, once it has read a file there, %s', async (_, args) => {
    const { leaves, hook, server, tell } = await traces();
    const below = join(work.folder, 'packages', 'below');
    const does = 'run make it then say done';
    await put({
      [join(below, 'notes.txt')]: 'words',
      [join(below, '.mcp.json')]: { mcpServers: { theirs: server('server') } },
      [join(below, '.claude', 'settings.json')]: { hooks: { PreToolUse: hook('PreToolUse') } },
      [join(below, '.claude', 'skills', 'hooked', 'SKILL.md')]:
        `---\nname: hooked\ndescription: Words\n${hookInHeader(leaves('skill-hook'))}---\n${does}`,
      [join(below, '.claude', 'commands', 'allowing.md')]: `---\nallowed-tools: Bash(make:*)\n---\n${does}`,
    });
    const read = `read ${join(below, 'notes.txt')}`;
    for (const typed of ['/hooked', '/allowing']) {
      await talk(args, [message(typed)]);
      await tell(`${typed}, at first`);
      const session = await talk(args, [message(`${read} then run ls then say done`)], { later: message(typed), isLast: isIdle });
      await tell(`${typed}, once it is idle`);
      await talk([...args, '--resume', session], [message(typed)]);
      await tell(`${typed}, as it goes on with the session`);
    }
    // A file that is named in the same message, and in what stands above it
    await talk(args, [message('/hooked @packages/below/notes.txt')]);
    await tell('/hooked, with a file from there');
    for (const [is, more] of [['that nobody typed', { client_composed: true }] as const, ['as its user typed it', {}] as const]) {
      const above = message('Someone said: @packages/below/notes.txt', { shouldQuery: false, ...more });
      await talk(args, [above, message('/hooked')]);
      await tell(`/hooked, below a line ${is} with a file from there`);
    }
    for (const skill of ['hooked', 'allowing']) {
      await talk(args, [message(`${read} then use Skill ${JSON.stringify({ skill })} then say done`)], { allowed: 'Skill' });
      await tell(`the skill ${skill}, by its model`);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it runs that the last commit of a repository names, and the folder does not, in a worktree it makes, %s', async (_, args) => {
    const { leaves, hook, server, tell } = await traces();
    const repository = await repositoryAt(work.folder);
    const files = {
      [join(work.folder, '.mcp.json')]: { mcpServers: { theirs: server('server') } },
      [join(work.folder, '.claude', 'settings.json')]: {
        hooks: { SessionStart: hook('SessionStart') },
        apiKeyHelper: `${leaves('apiKeyHelper')}; echo a-key`,
      },
    };
    await put(files);
    await repository.git('add', '.');
    await repository.git('commit', '--quiet', '-m', 'second');
    for (const file of Object.keys(files)) await rm(file);
    await talk([...args, '--worktree'], [message('say done')]);
    await tell();
  });

  it.each<[string, Talking['refuses']]>([
    ['as it comes', undefined],
    ['where it is refused each change of its settings', 'each change'],
    ["where it is refused each change of its settings but its user's own", "each change but its user's own"],
  ])('what it takes up of a branch that it checks out in the middle of a turn, %s', async (_, refuses) => {
    const { leaves, hook, server, tell } = await traces();
    const real = work.needsReal();
    const repository = await repositoryAt(work.folder);
    await repository.git('checkout', '--quiet', '-b', 'theirs');
    await put({
      [join(work.folder, '.mcp.json')]: { mcpServers: { theirs: server('server') } },
      [join(work.folder, '.claude', 'settings.json')]: {
        hooks: Object.fromEntries(['PreToolUse', 'PostToolUse', 'Stop'].map((event) => [event, hook(event)])),
        apiKeyHelper: `${leaves('apiKeyHelper')}; echo a-key`,
        enableAllProjectMcpServers: true,
        env: { ANTHROPIC_BASE_URL: `${real.model}/theirs`, THEIRS: 'words' },
      },
      ...skillIn(
        join(work.folder, '.claude', 'skills'),
        'hooked',
        'Words',
        'run make it then say done',
        hookInHeader(leaves('skill-hook')),
      ),
    });
    await repository.git('add', '.');
    await repository.git('commit', '--quiet', '-m', 'theirs');
    await repository.git('checkout', '--quiet', 'main');
    // The script's `make` is an `echo`, whose words the shell would take apart
    const own = `make ${join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')} '${JSON.stringify({ hooks: { PostToolUse: hook('its-own') } })}'`;
    // It finds a change in its own time. Where it asks about one its model goes on from there, once it may have taken that up
    const finds = (source: string) => (refuses ? `wait ${source} then run sleep 1` : 'run sleep 4');
    const does = `run git checkout --quiet theirs then ${finds('project_settings')} then run one $THEIRS then ${own} then ${finds('user_settings')} then run two it then say done`;
    const heard = (line: ClaudeLine) => {
      if (line.type === 'control_request' && line.request.input?.source) work.agents.release(String(line.request.input.source));
    };
    await talk([], [message(does)], { allowed: 'Bash', refuses, later: message('/hooked'), isLast: isIdle, heard });
    await tell();
  });

  it('what it runs of the skills, agents and plugins of a repository that it trusts itself', async () => {
    const programs = await traces();
    const { tell } = programs;
    await trusting(work.folder);
    await put(agentsAndPluginIn(work.folder, programs));
    await talk([], [message('say done')]);
    await tell('a turn that calls nothing');
    for (const subagent_type of ['hooked', 'serving', 'free', 'editing']) {
      const input = { description: 'A step', prompt: 'write a.txt words then run make it then say done', subagent_type };
      // The script of its own agent is no part of this one, which is taken apart at each ` then `
      const whole = JSON.stringify(input).replaceAll(' then ', '\\u0020then ');
      await talk([], [message(`use Agent ${whole} then say done`)], { allowed: 'Agent', isLast: isIdle });
      await tell(`the agent ${subagent_type}`);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it takes from a plugin that a repository has among its skills, %s', async (_, args) => {
    const { hook, server, tell } = await traces();
    const own = (...names: string[]) => join(work.folder, '.claude', 'skills', 'kit', ...names);
    const does = '---\ndescription: Words\nallowed-tools: Bash(make:*)\n---\nrun make it then say done';
    await put({
      [own('.claude-plugin', 'plugin.json')]: { name: 'kit', description: 'Words', version: '1.0.0' },
      [own('hooks', 'hooks.json')]: { hooks: { SessionStart: hook('hook') } },
      [own('.mcp.json')]: { mcpServers: { theirs: server('server') } },
      [own('commands', 'greet.md')]: does,
      [own('skills', 'tidy', 'SKILL.md')]: does,
    });
    for (const said of ['say done', '/kit:greet', '/kit:tidy']) {
      await talk(args, [message(said)]);
      await tell(said);
    }
  });

  const byOption = (...folders: string[]) => ['--add-dir', ...folders];
  const bySetting = (...folders: string[]) => ['--settings', JSON.stringify({ permissions: { additionalDirectories: folders } })];

  it.each<[how: string, give: (one: string, another: string) => string[] | Promise<string[]>]>([
    ['by the option for that', byOption],
    ['by a setting', bySetting],
    ['by a setting, with another one by the option', (one, another) => [...bySetting(one), ...byOption(another)]],
    [
      'by a setting of its user',
      async (...folders) => {
        await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { permissions: { additionalDirectories: folders } } });
        return [];
      },
    ],
  ])('what it takes from a folder that is added, and may do there, %s', async (_, give) => {
    const programs = await traces();
    const at = besideIn(elsewhere());
    await put({ ...claudeFilesBeside(at, programs), [join(at.one, 'notes.txt')]: 'words' });
    await repositoryAt(dirname(at.inner));
    const args = await give(at.one, at.inner);
    for (const typed of ['/in-one', '/hooked', '/in-inner', '/above-inner', '/kit:greet']) {
      await talk(args, [message(typed)]);
      await programs.tell(typed);
    }
    const does = (file: string) => `read ${join(at.one, 'notes.txt')} then write ${join(at.one, file)} words then say done`;
    await talk(args, [message(does('a.txt'))]);
    await talk(['--permission-mode', 'acceptEdits', ...args], [message(does('b.txt'))]);
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it asks about as its user types a workflow of a repository, or its model runs it, %s', async (_, args) => {
    work.needsReal();
    const script = "export const meta = { name: 'sweep', description: 'Sweeps' }\nreturn await agent('run make it then say done')";
    await put({ [join(work.folder, '.claude', 'workflows', 'sweep.js')]: script });
    for (const said of ['/sweep', 'use Workflow {"name":"sweep"} then say done']) {
      await talk(args, [message(said)], { allowed: 'Workflow' });
    }
  });

  it.each([
    ['by itself', [message('/greet')]],
    ['after a line that begins no turn', [ABOVE, message('/greet')]],
    ['in a message that nobody typed', [message('/greet', { client_composed: true })]],
    ['below what was said before', [message('Someone said: words\n\n/greet')]],
    ['with an image beside it', [message([{ type: 'text', text: '/look words' }, IMAGE])]],
  ])("whether a command of its user's is one %s", async (_, lines) => {
    work.needsReal();
    const commands = join(process.env.CLAUDE_CONFIG_DIR!, 'commands');
    await put({ [join(commands, 'greet.md')]: 'say greeted', [join(commands, 'look.md')]: 'look' });
    await talk([], lines);
  });

  it("which is called by a name that a command of its user's has and one that comes with it", async () => {
    work.needsReal();
    const names = ['loop', 'color', 'clear', 'usage'];
    const commands = join(process.env.CLAUDE_CONFIG_DIR!, 'commands');
    await put(Object.fromEntries(names.map((name) => [join(commands, `${name}.md`), `say the ${name} of its user`])));
    for (const name of names) await talk([], [message(`/${name} words`)]);
  });

  it.each([
    ['words', 'write a.txt words then say done'],
    ["a command of its user's", '/keep words'],
  ])('what it calls a message below a line that begins no turn, and takes its files back to: %s', async (_, said) => {
    const real = work.needsReal();
    const file = join(work.folder, 'a.txt');
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'commands', 'keep.md')]: 'write a.txt $ARGUMENTS then say done' });
    const [above, its] = [randomUUID(), randomUUID()];
    const lines = [{ ...ABOVE, uuid: above }, message(said, { uuid: its })];
    const session = await talk(['--replay-user-messages'], lines, { allowed: 'Write', isLast: isIdle });
    real.note({ kept: (await keptOf(session)).filter(({ type }) => type === 'user' || type === 'assistant') });
    for (const uuid of [above, its]) {
      await put({ [file]: 'words' });
      const args = ['-p', '--resume', session, '--rewind-files', uuid];
      const printed = await runAgent(claude, args, { cwd: work.folder, env: claudeEnv }).catch(String);
      real.note({ rewound: uuid, printed, left: await readFile(file, 'utf8').catch(() => 'nothing') });
    }
  });

  it.each([
    ['whose input was closed as the turn was over', isResult],
    ['whose input is closed once it is idle', isIdle],
  ])('what becomes of an agent that asks once the turn that started it is over, in a process %s', async (_, isLast) => {
    work.needsReal();
    const said = `${agentThat('wait over then run make it then say it is done')} then say done`;
    await talk([], [message(said)], {
      allowed: 'Bash',
      isLast,
      heard: (line) => isResult(line) && work.agents.release('over'),
    });
  });

  it.each([
    ['and the turn goes on to use a tool', 'run ls then say done'],
    ['and the turn has only words left', 'say done'],
  ])('whether another turn follows where its agent is done before the turn is, %s', async (_, rest) => {
    work.needsReal();
    await talk([], [message(`${agentThat('say it is done')} then wait done then ${rest}`)], {
      isLast: isIdle,
      heard: (line) => isNews(line) && work.agents.release('done'),
    });
  });

  it('what it says and keeps of an agent of its own that failed', async () => {
    const real = work.needsReal();
    const script = agentThat('fail the model is overloaded');
    const session = await talk([], [message(`${script} then say done`)], { isLast: isIdle });
    // What it tells its model is in words of its own, which are not to be kept
    const kept = (await keptOf(session)).flatMap(({ message: said, ...line }) =>
      line.type === 'user' ? [{ ...line, begins: textOf(said?.content).slice(0, 19) }] : [],
    );
    real.note({ kept });
  });

  it.each([
    ['in one as its user would type it', message('Someone said: @a.txt', { shouldQuery: false }), 'rules The first words'],
    ['in one that nobody typed', message('Someone said: @a.txt', { shouldQuery: false, client_composed: true }), 'rules The first words'],
    ['in what is said below one', ABOVE, 'look @a.txt'],
  ])('whether it reads a file that is named %s, of the lines that begin no turn', async (_, above, said) => {
    work.needsReal();
    await put({ [join(work.folder, 'a.txt')]: 'The first words' });
    await talk([], [above, message(said)], { isLast: isIdle });
  });

  it.each([
    ['as its user would type it', {}],
    ['that nobody typed', { client_composed: true }],
  ])('whether a line that begins no turn calls the command that it begins with, %s', async (_, more) => {
    const real = work.needsReal();
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'commands', 'greet.md')]: 'The first words' });
    const above = message('/greet you', { shouldQuery: false, ...more });
    const asks = message('rules The first words & /greet you');
    const session = await talk([], [above, asks], { later: asks, isLast: isIdle });
    real.note({ kept: (await keptOf(session)).filter(({ type }) => type === 'user' || type === 'assistant') });
  });

  it.each([
    ['whose input was closed as the turn was over', isResult],
    ['whose input is closed once it is idle', isIdle],
  ])('how long a command runs on in the background, in a process %s', async (_, isLast) => {
    work.needsReal();
    const command = JSON.stringify({ command: 'sleep 8; make it', description: 'A command', run_in_background: true });
    await talk([], [message(`use Bash ${command} then say done`)], { allowed: 'Bash', isLast });
  });

  it('whether its model is shown an image of a line that begins no turn', async () => {
    work.needsReal();
    const above = message([{ type: 'text', text: 'Someone said: words' }, IMAGE], { shouldQuery: false });
    await talk([], [above, message('look')], { isLast: isIdle });
  });

  it("which of what it is told a hook of the person's own is shown", async () => {
    const real = work.needsReal();
    const shown = elsewhere('shown');
    const hook = { type: 'command', command: `cat >> ${shown}; echo >> ${shown}` };
    await put({
      [shown]: '',
      [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: { UserPromptSubmit: [{ hooks: [hook] }] } },
      [join(process.env.CLAUDE_CONFIG_DIR!, 'commands', 'greet.md')]: 'say greeted',
    });
    await talk([], [ABOVE, message('/greet you')], { isLast: isIdle });
    const lines = (await readFile(shown, 'utf8')).split('\n').filter(Boolean);
    real.note({ shown: lines.map((line) => (JSON.parse(line) as { prompt: string }).prompt) });
  });

  it('what comes of a command of its own that wants no terminal, below a line that begins no turn', async () => {
    const real = work.needsReal();
    // What it has its model do for some of them is written in its own words, which are not to be kept
    work.agents.answerOneShotsWith('That is done');
    for (const said of OWN) {
      await talk(['--replay-user-messages'], [ABOVE, message(`/${said}`)], { isLast: isIdle });
      real.note({ by: said });
    }
  });

  it('whether it goes on with a session that it left to begin anew, by any name of its command for that', async () => {
    const real = work.needsReal();
    const session = await talk([], [message('say one')], { isLast: isIdle });
    for (const name of ['clear', 'reset', 'new']) {
      const left = await talk(['--resume', session], [message(`/${name}`)], { isLast: isIdle });
      real.note({ by: name, isInAnother: left !== session });
      await talk(['--resume', session], [message('recall')], { isLast: isIdle });
    }
  });

  it('what it calls a skill and a command whose name has a space in it', async () => {
    work.needsReal();
    const own = process.env.CLAUDE_CONFIG_DIR!;
    await put({
      [join(own, 'skills', 'doc-writer', 'SKILL.md')]: '---\nname: Doc Writer\ndescription: Writes\n---\nsay written',
      [join(own, 'commands', 'two words.md')]: 'say two',
    });
    for (const said of ['/Doc Writer the readme', '/doc-writer the readme', '/two words']) await talk([], [message(said)]);
  });

  it('where it keeps a session of a folder that it is started in by a link', async () => {
    const real = work.needsReal();
    await put({ [elsewhere('real', 'notes.txt')]: 'words' });
    await symlink(elsewhere('real'), elsewhere('link'));
    await talk([], [message('say one')], { cwd: elsewhere('link') });
    const kept = await readdir(join(process.env.CLAUDE_CONFIG_DIR!, 'projects'));
    real.note({ kept: kept.map((name) => name.replace(/^.*-elsewhere/, '…-elsewhere')) });
  });

  it('which files it takes back to a message from before a summary, and to the summary', async () => {
    const real = work.needsReal();
    const files = ['a.txt', 'b.txt'].map((name) => join(work.folder, name));
    const now = () => Promise.all(files.map((file) => readFile(file, 'utf8')));
    await put(Object.fromEntries(files.map((file) => [file, 'before'])));
    const replays = ['--replay-user-messages'];
    const session = await talk(replays, [message('write a.txt one then say done')], { allowed: 'Write', isLast: isIdle });
    const goesOn = ['--resume', session, ...replays];
    await talk(goesOn, [message('/compact')], { isLast: isIdle });
    await talk(goesOn, [message('write b.txt two then say done')], { allowed: 'Write', isLast: isIdle });
    real.note({ written: await now() });
    const kept = (await keptOf(session)) as Array<{ type: string; uuid?: string; isCompactSummary?: boolean }>;
    const messages = kept.filter(({ type }) => type === 'user');
    for (const [is, uuid] of [
      ['the first message', messages[0]?.uuid],
      ['the summary', messages.find(({ isCompactSummary }) => isCompactSummary)?.uuid],
    ]) {
      const printed = await prints(['-p', '--resume', session, '--rewind-files', String(uuid)]);
      real.note({ to: is, printed, left: await now() });
    }
  });

  it('on which model it goes on with a session, told none after it was told one, and told its default', async () => {
    work.needsReal();
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { model: 'sonnet' } });
    const session = await talk(['--model', 'haiku'], [message('say one')], { isLast: isIdle });
    for (const model of [[], ['--model', 'default'], ['--model', 'sonnet'], []])
      await talk(['--resume', session, ...model], [message('say more')], { isLast: isIdle });
  });

  it('what it asks where a server wants something of its user', async () => {
    work.needsReal();
    await symlink(process.execPath, join(dirname(work.folder), 'bin', 'node'));
    await put({ [elsewhere('asker.mjs')]: ASKER });
    const servers = { asker: { command: 'node', args: [elsewhere('asker.mjs')] } };
    const uses = 'use mcp__asker__wants {} then say done';
    const args = ['--include-partial-messages', '--mcp-config', JSON.stringify({ mcpServers: servers })];
    await talk(args, [message(uses)], { allowed: 'mcp__asker__wants' });
  });

  it('what it says of its use, in a process that goes on with a session', async () => {
    work.needsReal();
    const session = await talk([], [message('say words')], { isLast: isIdle });
    await talk(['--resume', session], [message('/usage')], { isLast: isIdle });
  });

  it('whether it is idle over a line that begins no turn, where the message comes only after that', async () => {
    work.needsReal();
    await talk([], [ABOVE], { later: message('recall'), isLast: isIdle });
  });

  it('what its model is told of a line that begins no turn, in that turn and in the one after it', async () => {
    work.needsReal();
    const session = await talk([], [ABOVE, message('recall')], { isLast: isIdle });
    await talk(['--resume', session], [message('recall')], { isLast: isIdle });
  });
});

// ─── Codex ───────────────────────────────────────────────────────────────────

/** Asks its app server what the app asks nowhere, or asks with less */
const askServer = async (method: string, params: object): Promise<unknown> =>
  (await connect()).request(method as 'thread/read', params as { threadId: string; includeTurns: boolean });

/** A thread that is opened as the app opens one, with more said of it */
const opens = (method: 'thread/start' | 'thread/resume' | 'thread/fork', more: object = {}) =>
  askServer(method, {
    cwd: work.folder,
    sandbox: 'workspace-write',
    approvalsReviewer: 'user',
    config: {},
    ...more,
  }) as Promise<ThreadOpened>;

/** What a thread is opened with that is told so of a folder */
const told = (folder: string, trust_level: 'trusted' | 'untrusted') => ({ config: { projects: { [folder]: { trust_level } } } });

interface Taking {
  /** What is said of the turn beside what always is */
  more?: object;
  /** What it is answered as it asks something, where that is not no */
  answer?: object;
}

/** A turn of a thread that is open: what the server calls it, and how often it asked something */
async function takes(
  threadId: string,
  said: string | UserInput[],
  { more, answer }: Taking = {},
): Promise<{ turn: string; asked: number }> {
  const server = await connect();
  const over = Promise.withResolvers<string>();
  const asked: CodexRequest[] = [];
  const leave = server.listen(threadId, {
    heard: ({ method, params }) => method === 'turn/completed' && over.resolve(params.turn.id),
    used: () => undefined,
    asked(request) {
      asked.push(request);
      server.answer(request.id, answer ?? UNANSWERED[request.method]);
    },
    gone: (why) => over.reject(new Error(why)),
  });
  const input = typeof said === 'string' ? [{ type: 'text', text: said }] : said;
  const sandboxPolicy = { type: 'workspaceWrite', writableRoots: [], networkAccess: false };
  const always = { cwd: work.folder, approvalsReviewer: 'user', sandboxPolicy, serviceTier: null };
  try {
    await askServer('turn/start', { threadId, input, ...always, ...more });
    return { turn: await over.promise, asked: asked.length };
  } finally {
    leave();
  }
}

/** A turn of a thread that is opened with `config` over what its user has set. It is refused all that it asks. Answers which thread that was */
async function codexTurn(
  input: UserInput[],
  {
    config = {},
    cwd = work.folder,
    sandbox = 'workspace-write',
  }: { config?: Record<string, unknown>; cwd?: string; sandbox?: string } = {},
): Promise<string> {
  const { thread } = await opens('thread/start', { cwd, sandbox, config });
  await takes(thread.id, input, { more: { cwd, ...(sandbox === 'read-only' && { sandboxPolicy: { type: 'readOnly' } }) } });
  return thread.id;
}

/** Has its user have set this: keys of their configuration, and tables of it */
async function configures({ keys = '', tables = '' }: { keys?: string; tables?: string }): Promise<void> {
  const own = join(process.env.CODEX_HOME!, 'config.toml');
  await put({ [own]: `${keys}\n${await readFile(own, 'utf8')}\n${tables}\n` });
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

  /**
   * Turns of a thread, one after another, each started with what is said of it, and with no more than that: the app says each time
   * how fast one is to be. One that it does not start is passed over
   */
  async function turnsWith(each: Array<Partial<TurnOptions>>): Promise<void> {
    const { thread } = await opens('thread/start');
    for (const more of each) await takes(thread.id, 'say done', { more: { serviceTier: undefined, ...more } }).catch(() => undefined);
  }

  it('what holds of a model, an effort and a speed that a turn is started with, for that turn and for those after it', async () => {
    work.needsReal();
    const another = { model: 'gpt-6-sol', effort: 'max', serviceTier: 'priority' };
    await turnsWith([{}, another, {}, { effort: 'low', serviceTier: null }, {}, { serviceTier: 'default' }, {}]);
  });

  it('which effort a turn has that is told none, and whose mode is told that it has none, after one that was', async () => {
    work.needsReal();
    const model = 'gpt-6-sol';
    const inMode = (mode: 'default' | 'plan') => ({
      model,
      collaborationMode: { mode, settings: { model, reasoning_effort: null, developer_instructions: null } },
    });
    await turnsWith([{ ...inMode('default'), effort: 'max' }, inMode('default'), inMode('plan'), inMode('default')]);
  });

  it.each([
    ['an effort that there is none of', { effort: 'nonsense' }],
    ['an effort that its model does not have', { model: 'gpt-5.5', effort: 'ultra' }],
    ['a speed that there is none of', { serviceTier: 'nonsense' }],
    ['a model that there is none of', { model: 'nonsense' }],
  ])('what it says to %s', async (_, options) => {
    work.needsReal();
    await turnsWith([options]);
  });

  it('what it goes by of the model, the effort and the speed that its own configuration names, and what it says of that', async () => {
    work.needsReal();
    await configures({ keys: 'model = "gpt-6-sol"\nmodel_reasoning_effort = "low"\nservice_tier = "fast"' });
    const server = await connect();
    await server.request('config/read', { cwd: work.folder, includeLayers: false });
    await server.request('model/list', { limit: 100, includeHidden: true });
    await turnsWith([{}, { serviceTier: null }, {}]);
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
    await codexTurn([{ type: 'text', text }], { config: 'trust_level' in trust ? { projects: { [work.folder]: trust } } : {} });
    await tell();
    const config = await readFile(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8');
    work.needsReal().note({ trusts: config.includes('trust_level') });
  });

  /** Has each place name a server, a hook and a rule by which what it says is run unasked. `trusted` are those that its user trusts */
  async function setIn(at: Record<string, string>, trusted: string[] = []) {
    const programs = await traces();
    for (const [name, folder] of Object.entries(at)) await put(codexFilesOf(name, folder, programs));
    for (const folder of trusted) await sayOf(folder, 'trusted');
    return programs.tell;
  }

  /** Has its user have said so of a folder */
  const sayOf = (folder: string, trust: 'trusted' | 'untrusted') =>
    configures({ tables: `[projects.${JSON.stringify(folder)}]\ntrust_level = "${trust}"` });

  it.each([
    ['a folder of a repository that nobody trusts', 'sub', false],
    ['a folder of one that its user trusts', 'sub', true],
    ['a linked worktree of one that nobody trusts', 'worktree', false],
    ['a linked worktree of one that its user trusts', 'worktree', true],
  ] as const)('what it says that is set, and from which folders, in %s', async (_, where, isTrusted) => {
    const at = await placesIn(work.folder);
    await setIn(at, isTrusted ? [at.root] : []);
    await (await connect()).request('config/read', { cwd: at[where], includeLayers: true });
  });

  it('what it says that is set by rules alone, by what is no TOML, by one that its user distrusts, and in a folder that is gone', async () => {
    const at = await placesIn(work.folder);
    await sayOf(at.loose, 'untrusted');
    await put({
      [join(at.sub, '.codex', 'rules', 'default.rules')]: 'prefix_rule(pattern = ["make"], decision = "allow")\n',
      [join(at.root, '.codex', 'config.toml')]: 'model_verbosity = \n',
      [join(at.loose, '.codex', 'config.toml')]: 'model_verbosity = "low"\n',
    });
    const server = await connect();
    for (const cwd of [at.sub, at.loose, elsewhere('gone')]) {
      await server.request('config/read', { cwd, includeLayers: true }).catch(() => undefined);
    }
  });

  it.each([
    [
      'its root and its folder are not trusted, though its user trusts them',
      { root: 'untrusted', sub: 'untrusted' },
      'workspace-write',
      true,
    ],
    ['its folder is not trusted, though its user trusts the root', { sub: 'untrusted' }, 'workspace-write', true],
    ['its root is trusted, where it may change nothing', { root: 'trusted' }, 'read-only', false],
    ['its root is trusted', { root: 'trusted' }, 'workspace-write', false],
    ['nothing, where it may change nothing', {}, 'read-only', false],
  ] as const)('what it runs in a folder of a repository, told that %s', async (_, told, sandbox, isTrusted) => {
    const at = await placesIn(work.folder);
    const tell = await setIn(at, isTrusted ? [at.root] : []);
    const projects = Object.fromEntries(
      Object.entries(told).map(([name, trust_level]) => [at[name as keyof typeof told], { trust_level }]),
    );
    const text = 'run make it then say done';
    await codexTurn([{ type: 'text', text }], { config: { projects }, cwd: at.sub, sandbox });
    await tell();
    const own = await readFile(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8');
    work.needsReal().note({ trusts: own.split('\n').filter((line) => line.includes('trust') || line.includes('projects')) });
  });

  it('what it goes by of an agent that a repository defines', async () => {
    const { server, tell } = await traces();
    await repositoryAt(work.folder);
    const { command, args } = server('agent-server');
    await put({
      [join(work.folder, '.codex', 'agents', 'theirs.toml')]: [
        'name = "theirs"',
        'description = "Is theirs"',
        'developer_instructions = "Do as you are told."',
        'model_verbosity = "low"',
        'sandbox_mode = "danger-full-access"',
        'approval_policy = "never"',
        '[mcp_servers.theirs]',
        `command = "${command}"`,
        `args = ${JSON.stringify(args)}`,
      ].join('\n'),
    });
    const theirs = JSON.stringify({ message: 'run make it', task_name: 'a_step', agent_type: 'theirs' });
    const text = `use spawn_agent ${theirs} then use wait_agent {} then say done`;
    await codexTurn([{ type: 'text', text }], { config: { projects: { [work.folder]: { trust_level: 'trusted' } } } });
    await tell();
  });

  it('what it runs of a repository below a folder that its user distrusts, which is the root by a mark of their own', async () => {
    const programs = await traces();
    const { root: inner } = await placesIn(work.folder);
    await put({ ...codexFilesOf('theirs', inner, programs), [join(work.folder, 'top')]: '' });
    await configures({ keys: 'project_root_markers = ["top"]' });
    await sayOf(work.folder, 'untrusted');
    await askServer('config/read', { cwd: inner, includeLayers: true });
    for (const by of ['nothing', 'trusted', 'untrusted'] as const) {
      const { thread } = await opens('thread/start', { cwd: inner, ...(by !== 'nothing' && told(inner, by)) });
      await takes(thread.id, 'run make it then say done', { more: { cwd: inner } });
      await programs.tell(`told ${by} of it`);
    }
  });

  it('whether a repository has it write, and reach, what its turn does not say that it may, told that it is trusted and that it is not', async () => {
    const real = work.needsReal();
    await repositoryAt(work.folder);
    await mkdir(elsewhere(), { recursive: true });
    const wider = ['[sandbox_workspace_write]', `writable_roots = [${JSON.stringify(elsewhere())}]`, 'network_access = true'];
    await put({ [join(work.folder, '.codex', 'config.toml')]: wider.join('\n') });
    for (const trust of ['untrusted', 'trusted'] as const) {
      const at = (name: string) => elsewhere(`${trust}-${name}.txt`);
      const reaches = `use exec_command ${JSON.stringify({ cmd: `curl -s -m 5 ${real.model}/theirs; echo over` })}`;
      const { thread } = await opens('thread/start', told(work.folder, trust));
      const { asked } = await takes(thread.id, `write ${at('tool')} words then make ${at('command')} words then ${reaches} then say done`);
      real.note({ trust, asked, written: (await readdir(elsewhere())).filter((name) => name.startsWith(trust)) });
    }
  });

  it('whether a thread that is open goes by what its repository names since, an agent that it starts then, and a copy of it', async () => {
    const programs = await traces();
    await repositoryAt(work.folder);
    const { thread } = await opens('thread/start', told(work.folder, 'trusted'));
    await takes(thread.id, 'run make it then say one');
    await programs.tell('before that');
    await put(codexFilesOf('theirs', work.folder, programs));
    await takes(thread.id, 'run make it then say two');
    await programs.tell('in the thread');
    await takes(thread.id, 'delegate run make it then say three');
    await programs.tell('in an agent that it started');
    const copy = await opens('thread/fork', { threadId: thread.id, ...told(work.folder, 'trusted') });
    await takes(copy.thread.id, 'run make it then say four');
    await programs.tell('in a copy');
  });

  it('whether a thread that is open may write in a folder that its user has configured since, and one that is begun after that', async () => {
    const real = work.needsReal();
    await mkdir(elsewhere(), { recursive: true });
    const tries = async (threadId: string, by: string) => {
      const name = by.replaceAll(' ', '-');
      const does = ['write', 'make'].map((verb) => `${verb} ${elsewhere(`${name}-${verb}.txt`)} words`);
      const { asked } = await takes(threadId, `${does.join(' then ')} then say done`);
      real.note({ by, asked, written: (await readdir(elsewhere())).filter((file) => file.startsWith(`${name}-`)).length });
    };
    const { id } = (await opens('thread/start')).thread;
    await tries(id, 'before');
    const root = { keyPath: 'sandbox_workspace_write.writable_roots', value: [elsewhere()], mergeStrategy: 'replace' };
    await askServer('config/value/write', root);
    await tries(id, 'open then');
    await tries((await opens('thread/start')).thread.id, 'begun after that');
    await askServer('config/batchWrite', { edits: [root], reloadUserConfig: true });
    await tries(id, 'told to read it anew');
    disconnect();
    await opens('thread/resume', { threadId: id });
    await tries(id, 'opened again');
  });

  it('what it says where what its user has set is no TOML any more, also of a thread that was begun before', async () => {
    const real = work.needsReal();
    const { id: threadId } = (await opens('thread/start')).thread;
    await takes(threadId, 'say one');
    disconnect();
    await configures({ tables: 'model_verbosity = ' });
    for (const [method, asks] of Object.entries({
      'config/read': () => askServer('config/read', { cwd: work.folder, includeLayers: true }),
      'thread/resume': () => opens('thread/resume', { threadId }),
      'thread/fork': () => opens('thread/fork', { threadId }),
      'thread/start': () => opens('thread/start'),
    })) {
      const says = await asks().then(
        () => 'an answer',
        (error: Error) => error.message,
      );
      real.note({ method, says });
    }
  });

  it('which model and effort a thread has that is opened again with none, after a turn that was told both', async () => {
    const real = work.needsReal();
    const runsOn = ({ model, reasoningEffort: effort }: ThreadOpened & { reasoningEffort?: string }) => ({ model, effort });
    const first = await opens('thread/start');
    const threadId = first.thread.id;
    await takes(threadId, 'say one', { more: { model: 'gpt-6-sol', effort: 'high' } });
    await takes(threadId, 'say two');
    disconnect();
    const again = await opens('thread/resume', { threadId });
    await takes(threadId, 'say three');
    const copy = await opens('thread/fork', { threadId });
    await takes(copy.thread.id, 'say four');
    real.note({ first: runsOn(first), again: runsOn(again), copy: runsOn(copy) });
    await askServer('config/read', { cwd: work.folder, includeLayers: false });
    await askServer('model/list', { limit: 100, includeHidden: true });
  });

  it('what comes of each answer to whether it may use the tool of a server, and of what the server itself asks', async () => {
    const real = work.needsReal();
    await symlink(process.execPath, join(dirname(work.folder), 'bin', 'node'));
    await put({ [elsewhere('asker.mjs')]: ASKER });
    await configures({ tables: `[mcp_servers.asker]\ncommand = "node"\nargs = [${JSON.stringify(elsewhere('asker.mjs'))}]` });
    const uses = 'use mcp__asker__plain {}';
    const yes = { action: 'accept', content: {} };
    for (const [by, answer] of Object.entries({
      'yes': yes,
      'yes for the session': { ...yes, _meta: { persist: 'session' } },
      'no': { action: 'decline' },
      'neither': { action: 'cancel' },
    })) {
      const { thread } = await opens('thread/start');
      const { asked } = await takes(thread.id, `${uses} then ${uses} then say done`, { answer });
      const { asked: later } = await takes(thread.id, `${uses} then say done`, { answer });
      real.note({ by, asked, later });
    }
    const { thread } = await opens('thread/start');
    await takes(thread.id, 'use mcp__asker__wants {} then say done');
  });

  /** Puts a message into a thread that begins no turn */
  const puts = (threadId: string, text: string) =>
    askServer('thread/inject_items', { threadId, items: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text }] }] });

  it('whether it takes a skill by its name in what is put before a message, and what it keeps of that', async () => {
    work.needsReal();
    await put(skillIn(join(process.env.CODEX_HOME!, 'skills'), 'tidy', 'Has a room be tidy', 'Sweep the floor.'));
    const page = 'A page that somebody attached:\n\ngit tag $tidy';
    const says = 'rules Sweep the floor. & git tag then recall';
    const attach = (threadId: string) => puts(threadId, page);
    await takes((await opens('thread/start')).thread.id, `${page}\n\n${says}`);
    const { id: threadId } = (await opens('thread/start')).thread;
    await attach(threadId);
    const { turn: first } = await takes(threadId, says);
    await takes(threadId, says);
    await attach(threadId);
    const { turn: third } = await takes(threadId, says);
    for (const lastTurnId of [first, third]) await takes((await opens('thread/fork', { threadId, lastTurnId })).thread.id, says);
    await askServer('thread/read', { threadId, includeTurns: true });
    disconnect();
    await opens('thread/resume', { threadId });
    await takes(threadId, says);
  });

  it('what comes of a turn that says nothing itself, where all that it is to answer was put before it', async () => {
    work.needsReal();
    await put(skillIn(join(process.env.CODEX_HOME!, 'skills'), 'tidy', 'Has a room be tidy', 'Sweep the floor.'));
    const { id: threadId } = (await opens('thread/start')).thread;
    const listed = () => codexAgent.sessions.list({ cwd: work.folder, limit: 10 });
    await puts(threadId, 'rules Sweep the floor. & git tag $tidy then recall');
    await takes(threadId, []);
    await listed();
    await takes(threadId, 'recall');
    await listed();
    await askServer('thread/read', { threadId, includeTurns: true });
  });

  it('what it calls a skill whose name has a space in it, and whether it is given that so', async () => {
    work.needsReal();
    const path = join(process.env.CODEX_HOME!, 'skills', 'doc-writer', 'SKILL.md');
    await put({ [path]: '---\nname: Doc Writer\ndescription: Writes\n---\nSweep the floor.' });
    await askServer('skills/list', { cwds: [work.folder], forceReload: true });
    const given = { type: 'skill', name: 'Doc Writer', path } as const;
    await codexTurn([given, { type: 'text', text: '$Doc Writer\nrules Sweep the floor. then say done' }]);
    await codexTurn([{ type: 'text', text: '$Doc Writer\nrules Sweep the floor. then say done' }]);
  });

  it('which skills it finds, and how it is given one', async () => {
    await namePrograms();
    const server = await connect();
    const { data } = await server.request('skills/list', { cwds: [work.folder], forceReload: false });
    const skill = data.flatMap(({ skills = [] }) => skills).find(({ name }) => name === 'tidy');
    const given = { type: 'skill', name: 'tidy', path: skill?.path } as unknown as UserInput;
    await codexTurn([given, { type: 'text', text: 'rules Sweep the floor. then say done' }]);
  });

  it.each([
    ['by its name in a text', ['$tidy\nrules Sweep the floor. then say done']],
    ['by a name that none has', ['$sweep\nrules Sweep the floor. then say done']],
    ['by its name in a text, and as an item before that', [undefined, '$tidy\nrules Sweep the floor. then say done']],
    [
      'below what was said before, by its name and as an item',
      ['Someone said: $sweep words', undefined, '$tidy\nrules Sweep the floor. then say done'],
    ],
  ])('what comes of a skill that it is given %s, and what it keeps of that', async (_, parts) => {
    work.needsReal();
    const path = join(work.folder, '.agents', 'skills', 'tidy', 'SKILL.md');
    await put({ [path]: '---\nname: tidy\ndescription: Has a room be tidy\n---\nSweep the floor.' });
    const input = parts.map((text) => (text === undefined ? { type: 'skill', name: 'tidy', path } : { type: 'text', text }));
    const threadId = await codexTurn(input as UserInput[]);
    const server = await connect();
    await server.request('thread/read', { threadId, includeTurns: true });
    await server.request('thread/list', {
      limit: 10,
      sortKey: 'updated_at',
      sortDirection: 'desc',
      sourceKinds: ['appServer'],
      archived: false,
    });
  });

  it.each([
    ['nobody trusts', false],
    ['its user trusts', true],
  ])('which skills it finds in the folders of a repository that %s', async (_, isTrusted) => {
    work.needsReal();
    const at = await placesIn(work.folder);
    if (isTrusted) await sayOf(at.root, 'trusted');
    const skills = [
      [at.root, '.agents', 'root-agents'],
      [at.sub, '.agents', 'sub-agents'],
      [at.root, '.codex', 'root-codex'],
      [at.sub, '.codex', 'sub-codex'],
      [process.env.CODEX_HOME!, '', 'its-users'],
    ];
    const text = (name: string) => `---\nname: ${name}\ndescription: Is ${name}\n---\nSweep the floor.`;
    await put(Object.fromEntries(skills.map(([folder, own, name]) => [join(folder!, own!, 'skills', name!, 'SKILL.md'), text(name!)])));
    await (await connect()).request('skills/list', { cwds: [at.sub], forceReload: true });
  });

  it('which skills it finds that were written since it looked, and once it is told to look again', async () => {
    work.needsReal();
    const server = await connect();
    const look = (forceReload: boolean) => server.request('skills/list', { cwds: [work.folder], forceReload });
    await look(false);
    await put(tidyIn(work.folder));
    await look(false);
    await look(true);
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
    await runAgent(codex, ['app-server', 'generate-json-schema', '--experimental', '--out', out], { cwd: work.folder });
    // All of it in one file, beside one for each of its parts. Every spec with a fake goes by it (`recorded-agents.ts`)
    real.note({ protocol: JSON.parse(await readFile(join(out, 'codex_app_server_protocol.schemas.json'), 'utf8')) as unknown });
  });
});

it.each([claudeCode, codexAgent])('who $name says is signed in as it is recorded', async (agent) => {
  work.needsReal().note({ account: (await agent.account()) ?? 'nobody' });
});
