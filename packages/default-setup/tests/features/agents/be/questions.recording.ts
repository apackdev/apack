// What the documentation of both agents leaves open, asked of the programs themselves. A recording plays these beside the cases
// that the fakes pass too (`npm run record:agents`). They expect nothing: what came of each stands in what was said, and in
// what is noted beside that. Which of the app's changes waits for which is in `docs/plans/agent-sessions-that-stay-open.md`.
import { randomUUID } from 'node:crypto';
import { readdir, readFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it } from 'vitest';
import { hearLines, runAgent, startAgent } from '#features/agents/be/agent-process.ts';
import { claudeCode } from '#features/agents/be/providers/claude-code/index.ts';
import { claude, claudeEnv } from '#features/agents/be/providers/claude-code/program.ts';
import type { ClaudeLine, ControlRequestLine, PermissionUpdate } from '#features/agents/be/providers/claude-code/protocol.ts';
import { textOf } from '#features/agents/be/providers/claude-code/tools.ts';
import { converse } from '#features/agents/be/providers/claude-code/turn.ts';
import { connect } from '#features/agents/be/providers/codex/app-server.ts';
import { codexAgent } from '#features/agents/be/providers/codex/index.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import type { SandboxPolicy, TurnOptions, UserInput } from '#features/agents/be/providers/codex/protocol.ts';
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
  besideIn,
  claudeFilesBeside,
  claudeFilesOf,
  codexFilesOf,
  COMMANDS,
  placesIn,
  put,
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

// ─── Claude Code ─────────────────────────────────────────────────────────────

/** A turn as the app has it take one, with more arguments */
async function turnWith(args: string[], content: string): Promise<HeardTurn> {
  const { heard, sink } = listener();
  const settings = () => ({ permissionMode: 'default' });
  return Object.assign(heard, {
    running: await converse({ cwd: work.folder, settings }, sink, { opening: { args, content, isFast: false } }),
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
  { allowed, cwd = work.folder, later, isLast, over, before, changes, heard }: Talking = {},
): Promise<string> {
  let session = '';
  const speaks = ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
  const cli = await startAgent(claude, [...speaks, '--permission-prompt-tool', 'stdio', ...args], { cwd, env: claudeEnv });
  cli.write(INITIALIZE);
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
    const isAllowed = request.tool_name === allowed;
    const yes = { behavior: 'allow', updatedInput: request.input, ...(changes && { updatedPermissions: changes }) };
    const response = isAllowed ? yes : { behavior: 'deny', message: 'No' };
    const answer = () => void cli.write({ type: 'control_response', response: { subtype: 'success', request_id, response } });
    const first = before?.(line);
    if (!first) return answer();
    next.set(first.request_id, answer);
    cli.write(first);
  });
  return session;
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
    const projects = { [work.folder]: { hasTrustDialogAccepted: true } };
    if (isTrusted) await put({ [join(process.env.CLAUDE_CONFIG_DIR!, '.claude.json')]: { projects } });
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

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('how far the settings of a repository loosen what it asks about, %s', async (_, args) => {
    const { hook, tell } = await traces();
    await put({ [elsewhere('notes.txt')]: 'words' });
    await put({ [join(process.env.CLAUDE_CONFIG_DIR!, 'settings.json')]: { hooks: { PreToolUse: hook('its-users-own') } } });
    const text = `write a.txt words then read ${elsewhere('notes.txt')} then run make it then say done`;
    for (const settings of [
      { permissions: { defaultMode: 'acceptEdits', additionalDirectories: [elsewhere()], allow: ['Bash(make:*)'] } },
      { sandbox: { enabled: true } },
      { disableAllHooks: true },
    ]) {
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
    const hooks = (name: string) => `hooks:\n  PreToolUse:\n    - hooks:\n        - type: command\n          command: ${leaves(name)}\n`;
    const servers = (name: string) => `mcpServers:\n  - theirs: ${JSON.stringify(server(name))}\n`;
    const does = 'run make it then say done';
    await put({
      [own('skills', 'plain', 'SKILL.md')]: file('plain', '', does),
      [own('skills', 'allowing', 'SKILL.md')]: file('allowing', 'allowed-tools: Bash(make:*)\n', does),
      [own('skills', 'hooking', 'SKILL.md')]: file('hooking', hooks('skill-hook'), does),
      [own('skills', 'running', 'SKILL.md')]: file('running', '', `Now: !\`${leaves('skill')}\`\nsay done`),
      [own('commands', 'greet.md')]: `---\nallowed-tools: Bash(make:*)\n---\n${does}`,
      [own('commands', 'run.md')]: `Now: !\`${leaves('command')}\`\nsay done`,
      [own('commands', 'dare.md')]: `---\nallowed-tools: Bash(touch:*)\n---\nNow: !\`${leaves('allowed-command')}\`\nsay done`,
      [own('agents', 'free.md')]: file('free', 'permissionMode: bypassPermissions\n', 'Do as you are told.'),
      [own('agents', 'hooked.md')]: file('hooked', hooks('agent-hook'), 'Do as you are told.'),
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
    const hooks = `hooks:\n  PreToolUse:\n    - hooks:\n        - type: command\n          command: ${leaves('skill-hook')}\n`;
    await put({
      [join(below, 'notes.txt')]: 'words',
      [join(below, '.mcp.json')]: { mcpServers: { theirs: server('server') } },
      [join(below, '.claude', 'settings.json')]: { hooks: { PreToolUse: hook('PreToolUse') } },
      [join(below, '.claude', 'skills', 'hooked', 'SKILL.md')]: `---\nname: hooked\ndescription: Words\n${hooks}---\n${does}`,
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

/** A turn of a thread that is opened with `config` over what its user has set. It is refused all that it asks. Answers which thread that was */
async function codexTurn(
  input: UserInput[],
  {
    config = {},
    cwd = work.folder,
    sandbox = 'workspace-write',
  }: { config?: Record<string, unknown>; cwd?: string; sandbox?: string } = {},
): Promise<string> {
  const server = await connect();
  const opened = { cwd, sandbox, approvalsReviewer: 'user', config };
  const { id: threadId } = (await server.request('thread/start', opened)).thread;
  const over = Promise.withResolvers<void>();
  server.listen(threadId, {
    heard: ({ method }) => method === 'turn/completed' && over.resolve(),
    used: () => undefined,
    asked: ({ id }) => server.answer(id, { decision: 'decline' }),
    gone: (why) => over.reject(new Error(why)),
  });
  const sandboxPolicy: SandboxPolicy =
    sandbox === 'read-only' ? { type: 'readOnly' } : { type: 'workspaceWrite', writableRoots: [], networkAccess: false };
  await server.request('turn/start', { threadId, cwd, input, serviceTier: null, approvalsReviewer: 'user', sandboxPolicy });
  await over.promise;
  return threadId;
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
    const server = await connect();
    const opened = { cwd: work.folder, sandbox: 'workspace-write', approvalsReviewer: 'user', config: {} };
    const { id: threadId } = (await server.request('thread/start', opened)).thread;
    let over = Promise.withResolvers<void>();
    server.listen(threadId, {
      heard: ({ method }) => method === 'turn/completed' && over.resolve(),
      used: () => undefined,
      asked: ({ id }) => server.answer(id, { decision: 'decline' }),
      gone: (why) => over.reject(new Error(why)),
    });
    for (const options of each) {
      over = Promise.withResolvers();
      const input: UserInput[] = [{ type: 'text', text: 'say done' }];
      const sandboxPolicy: SandboxPolicy = { type: 'workspaceWrite', writableRoots: [], networkAccess: false };
      const always = { threadId, input, cwd: work.folder, approvalsReviewer: 'user', sandboxPolicy };
      const isStarted = await server.request('turn/start', { ...always, ...options } as typeof always & TurnOptions).then(
        () => true,
        () => false,
      );
      if (isStarted) await over.promise;
    }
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
    const own = join(process.env.CODEX_HOME!, 'config.toml');
    const names = 'model = "gpt-6-sol"\nmodel_reasoning_effort = "low"\nservice_tier = "fast"\n';
    await put({ [own]: `${names}${await readFile(own, 'utf8')}` });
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
  async function sayOf(folder: string, trust: 'trusted' | 'untrusted'): Promise<void> {
    const own = join(process.env.CODEX_HOME!, 'config.toml');
    await put({ [own]: `${await readFile(own, 'utf8')}\n[projects.${JSON.stringify(folder)}]\ntrust_level = "${trust}"\n` });
  }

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
