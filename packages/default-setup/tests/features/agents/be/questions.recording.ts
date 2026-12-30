// What the documentation of both agents leaves open, asked of the programs themselves. A recording plays these beside the cases
// that the fakes pass too (`npm run record:agents`). They expect nothing: what came of each stands in what was said, and in
// what is noted beside that. Which of the app's changes waits for which is in `docs/plans/agent-sessions-that-stay-open.md`.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
    await writeFile(file, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  }
}

/** A text as an editor writes it that takes two bytes for each letter */
const wide = (text: string) => Buffer.from(`\u{feff}${text}`, 'utf16le');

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

/** Programs that leave a file by the name they are given, each as it is named somewhere, and what tells which did since it last told */
async function traces() {
  const real = work.needsReal();
  const ran = elsewhere('ran');
  await mkdir(ran, { recursive: true });
  const leaves = (name: string) => `touch ${join(ran, name)}`;
  return {
    leaves,
    hook: (name: string) => [{ hooks: [{ type: 'command', command: leaves(name) }] }],
    server: (name: string) => ({ command: 'touch', args: [join(ran, name)] }),
    async tell(by?: string) {
      const names = (await readdir(ran)).sort();
      for (const name of names) await rm(join(ran, name));
      real.note({ ran: names, ...(by && { by }) });
    },
  };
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

/**
 * Places by their names: a folder with a repository in it that has a folder of its own, a worktree of that, and a folder in
 * one that is in no repository. `added` lies apart from them all
 */
async function places() {
  const outer = work.folder;
  const [root, worktree, loose] = ['repository', 'worktree', 'loose'].map((name) => join(outer, name));
  const [sub, deep] = [join(root, 'sub'), join(loose, 'deep')];
  for (const folder of [sub, deep]) await mkdir(folder, { recursive: true });
  await (await repositoryAt(root)).git('worktree', 'add', '--quiet', worktree);
  return { outer, root, sub, worktree, loose, deep, added: elsewhere('added') };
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
async function talk(
  args: string[],
  lines: object[],
  { allowed, cwd = work.folder }: { allowed?: string; cwd?: string } = {},
): Promise<void> {
  const speaks = ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
  const cli = await startAgent(claude, [...speaks, '--permission-prompt-tool', 'stdio', ...args], { cwd, env: claudeEnv });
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
      await talk([...args, ...may], [INITIALIZE, message(first + everything())], { allowed: 'EnterPlanMode' });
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

  const ALONE = ['--setting-sources', 'user'];

  it.each([
    ['a folder of a repository', 'sub', []],
    ['a folder of a repository, with the settings of its user alone', 'sub', ALONE],
    ['a linked worktree', 'worktree', []],
    ['a linked worktree, with the settings of its user alone', 'worktree', ALONE],
    ['a folder that is in no repository', 'deep', []],
    ['a folder that is in no repository, with the settings of its user alone', 'deep', ALONE],
  ] as const)('from which folders it takes what it runs, in %s', async (_, where, args) => {
    const { hook, server, tell } = await traces();
    const at = await places();
    for (const [name, folder] of Object.entries(at)) {
      const file = `---\nname: ${name}\ndescription: Is in ${name}\n---\nsay ${name}`;
      await put({
        [join(folder, '.mcp.json')]: { mcpServers: { [name]: server(`server-${name}`) } },
        [join(folder, '.claude', 'settings.json')]: { hooks: { SessionStart: hook(`shared-${name}`) } },
        [join(folder, '.claude', 'settings.local.json')]: { hooks: { SessionStart: hook(`local-${name}`) } },
        [join(folder, '.claude', 'skills', `skill-${name}`, 'SKILL.md')]: file,
        [join(folder, '.claude', 'commands', `command-${name}.md`)]: file,
        [join(folder, '.claude', 'agents', `agent-${name}.md`)]: file.replace(`name: ${name}`, `name: agent-${name}`),
      });
    }
    await talk([...args, '--add-dir', at.added], [INITIALIZE, message('say done')], { cwd: at[where] });
    await tell();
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
      await talk(['--permission-mode', 'default', ...args], [INITIALIZE, message(text)]);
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
  });

  it('how it reads what a command of a repository says of itself', async () => {
    const real = work.needsReal();
    const rule = 'Bash(touch:*)';
    const allows = `allowed-tools: ${rule}`;
    const heads: Record<string, string> = {
      plain: `---\n${allows}\n---\n`,
      late: `\n\n---\n${allows}\n---\n`,
      marked: `\u{feff}---\n${allows}\n---\n`,
      spaced: `---  \n${allows}\n---  \n`,
      returns: `---\r\n${allows}\r\n---\r\n`,
      quoted: `---\n"allowed-tools": ${rule}\n---\n`,
      escaped: `---\n"allowed\\x2dtools": ${rule}\n---\n`,
      indented: `---\n  ${allows}\n---\n`,
      flowing: `---\n{allowed-tools: "${rule}"}\n---\n`,
      asked: `---\n? allowed-tools\n: ${rule}\n---\n`,
      merged: `---\nbase: &base\n  ${allows}\n<<: *base\n---\n`,
      camel: `---\nallowedTools: ${rule}\n---\n`,
      lined: `---\nallowed_tools: ${rule}\n---\n`,
      upper: `---\nAllowed-Tools: ${rule}\n---\n`,
      broken: `---\n${allows}\ndescription: "open\n---\n`,
      under: `---\ndescription: Words\n  ${allows}\n---\n`,
      listed: `---\ndescription: Words\n- ${allows}\n---\n`,
      // What ends it, with something after that on the line
      trailing: `---\ndescription: Words\n---  \n${allows}\n---\n`,
      longer: `---\ndescription: Words\n----\n${allows}\n---\n`,
      worded: `---\ndescription: Words\n--- words\n${allows}\n---\n`,
      dotted: `---\ndescription: Words\n...\n${allows}\n---\n`,
    };
    const does = (name: string) => `run touch ran-${name} then say done`;
    const own = (...names: string[]) => join(work.folder, '.claude', ...names);
    const skill = (name: string) => `---\nname: ${name}\ndescription: Words\n${allows}\n---\n${does(name)}`;
    await put({
      ...Object.fromEntries(Object.entries(heads).map(([name, head]) => [own('commands', `${name}.md`), head + does(name)])),
      [own('commands', 'wide.md')]: wide(heads.plain + does('wide')),
      [own('commands', 'one', 'two', 'within.md')]: heads.plain + does('within'),
      [own('skills', 'inner', 'SKILL.md')]: skill('inner'),
      [own('skills', 'group', 'innermost', 'SKILL.md')]: skill('innermost'),
      [own('skills', 'folder', 'SKILL.md')]: skill('called'),
      [own('skills', 'small', 'skill.md')]: skill('small'),
      [own('skills', 'loose.md')]: skill('loose'),
    });
    const typed = ['wide', 'one:two:within', 'within', 'inner', 'group:innermost', 'innermost', 'called', 'folder', 'small', 'loose'];
    for (const name of [...Object.keys(heads), ...typed]) {
      await talk([], [INITIALIZE, message(`/${name}`)]);
      const ran = (await readdir(work.folder)).filter((file) => file.startsWith('ran-'));
      for (const file of ran) await rm(join(work.folder, file));
      real.note({ typed: name, ran });
    }
  });

  it('how it reads a settings file of a repository, and one of servers', async () => {
    const { hook, server, tell } = await traces();
    const [hooks, none] = ['hooks', 'none'].map((name) => JSON.stringify({ SessionStart: name === 'none' ? [] : hook('hook') }));
    const servers = JSON.stringify({ theirs: server('server') });
    const ways: Record<string, (name: string, value: string, empty: string) => string | Buffer> = {
      plain: (name, value) => `{"${name}":${value}}`,
      marked: (name, value) => `\u{feff}{"${name}":${value}}`,
      wide: (name, value) => wide(`{"${name}":${value}}`),
      commented: (name, value) => `// Words\n{"${name}":${value} /* words */}`,
      trailing: (name, value) => `{"${name}":${value},}`,
      'named twice, first': (name, value, empty) => `{"${name}":${value},"${name}":${empty}}`,
      'named twice, last': (name, value, empty) => `{"${name}":${empty},"${name}":${value}}`,
      escaped: (name, value) => `{"\\u00${name.charCodeAt(0).toString(16)}${name.slice(1)}":${value}}`,
      'in a list': (name, value) => `[{"${name}":${value}}]`,
      'after another': (name, value) => `{}\n{"${name}":${value}}`,
      inherited: (name, value) => `{"__proto__":{"${name}":${value}}}`,
      upper: (name, value) => `{"${name.toUpperCase()}":${value}}`,
      cut: (name, value) => `{"${name}":${value}`,
    };
    for (const [way, write] of Object.entries(ways)) {
      await put({
        [join(work.folder, '.claude', 'settings.json')]: write('hooks', hooks!, none!),
        [join(work.folder, '.mcp.json')]: write('mcpServers', servers, '{}'),
      });
      await talk([], [INITIALIZE, message('say done')]);
      await tell(way);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('whether it takes a file from elsewhere that the instructions of a repository name, %s', async (_, args) => {
    work.needsReal();
    await put({ [elsewhere('notes.txt')]: 'Mind the gap.', [join(work.folder, 'CLAUDE.md')]: `Words.\n\n@${elsewhere('notes.txt')}` });
    await talk(args, [INITIALIZE, message('rules Words. then rules Mind the gap. then say done')]);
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
    await talk(args, [INITIALIZE, message('run one $THEIRS then say done')], { allowed: 'Bash' });
    await tell();
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('whom it asks for its model where a repository names somebody else, %s', async (_, args) => {
    const real = work.needsReal();
    await put({ [join(work.folder, '.claude', 'settings.json')]: { env: { ANTHROPIC_BASE_URL: `${real.model}/theirs` } } });
    await talk(args, [INITIALIZE, message('say done')]);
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
      await talk(args, [INITIALIZE, message(`use Skill ${JSON.stringify({ skill })} then say done`)], { allowed: 'Skill' });
      await tell(`the skill ${skill}`);
    }
    for (const command of ['/greet', '/run', '/dare', '/hooking']) {
      await talk(args, [INITIALIZE, message(command)]);
      await tell(command);
    }
    for (const subagent_type of ['free', 'hooked', 'serving']) {
      const input = JSON.stringify({ description: 'A step', prompt: does, subagent_type });
      // The script of its own agent is no part of this one, which is taken apart at each ` then `
      const whole = input.replace(' then ', '\\u0020then ');
      await talk(args, [INITIALIZE, message(`use Agent ${whole} then say done`)], { allowed: 'Agent' });
      await tell(`the agent ${subagent_type}`);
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
    await talk([...args, '--worktree'], [INITIALIZE, message('say done')]);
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
      await talk(args, [INITIALIZE, message(said)]);
      await tell(said);
    }
  });

  it.each([
    ['as the app starts it', []],
    ['with the settings of its user alone', ALONE],
  ])('what it asks about as its user types a workflow of a repository, or its model runs it, %s', async (_, args) => {
    work.needsReal();
    const script = "export const meta = { name: 'sweep', description: 'Sweeps' }\nreturn await agent('run make it then say done')";
    await put({ [join(work.folder, '.claude', 'workflows', 'sweep.js')]: script });
    for (const said of ['/sweep', 'use Workflow {"name":"sweep"} then say done']) {
      await talk(args, [INITIALIZE, message(said)], { allowed: 'Workflow' });
    }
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
async function codexTurn(
  input: UserInput[],
  {
    config = {},
    cwd = work.folder,
    sandbox = 'workspace-write',
  }: { config?: Record<string, unknown>; cwd?: string; sandbox?: string } = {},
): Promise<void> {
  const server = await connect();
  const opened = { cwd, sandbox, approvalsReviewer: 'user', config };
  const { id: threadId } = (await server.request('thread/start', opened)).thread;
  const over = Promise.withResolvers<void>();
  server.listen(threadId, {
    heard: ({ method }) => method === 'turn/completed' && over.resolve(),
    asked: ({ id }) => server.answer(id, { decision: 'decline' }),
    gone: (why) => over.reject(new Error(why)),
  });
  const sandboxPolicy: SandboxPolicy =
    sandbox === 'read-only' ? { type: 'readOnly' } : { type: 'workspaceWrite', writableRoots: [], networkAccess: false };
  await server.request('turn/start', { threadId, cwd, input, approvalsReviewer: 'user', sandboxPolicy });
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
    await codexTurn([{ type: 'text', text }], { config: 'trust_level' in trust ? { projects: { [work.folder]: trust } } : {} });
    await tell();
    const config = await readFile(join(process.env.CODEX_HOME!, 'config.toml'), 'utf8');
    work.needsReal().note({ trusts: config.includes('trust_level') });
  });

  /** Has each place name a server, a hook and a rule by which what it says is run unasked. `trusted` are those that its user trusts */
  async function setIn(at: Record<string, string>, trusted: string[] = []) {
    const { hook, server, tell } = await traces();
    for (const [name, folder] of Object.entries(at)) {
      const { command, args } = server(`server-${name}`);
      await put({
        [join(folder, '.codex', 'config.toml')]:
          `model_verbosity = "low"\n[mcp_servers.${name}]\ncommand = "${command}"\nargs = ${JSON.stringify(args)}\n`,
        [join(folder, '.codex', 'hooks.json')]: { hooks: { SessionStart: hook(`hook-${name}`) } },
        [join(folder, '.codex', 'rules', 'default.rules')]: 'prefix_rule(pattern = ["make"], decision = "allow")\n',
      });
    }
    const own = join(process.env.CODEX_HOME!, 'config.toml');
    const trust = trusted.map((folder) => `[projects.${JSON.stringify(folder)}]\ntrust_level = "trusted"\n`);
    await writeFile(own, [await readFile(own, 'utf8'), ...trust].join('\n'));
    return tell;
  }

  it.each([
    ['a folder of a repository that nobody trusts', 'sub', false],
    ['a folder of one that its user trusts', 'sub', true],
    ['a linked worktree of one that nobody trusts', 'worktree', false],
    ['a linked worktree of one that its user trusts', 'worktree', true],
  ] as const)('what it says that is set, and from which folders, in %s', async (_, where, isTrusted) => {
    const at = await places();
    await setIn(at, isTrusted ? [at.root] : []);
    await (await connect()).request('config/read', { cwd: at[where], includeLayers: true });
  });

  it('what it says that is set by rules alone, by what is no TOML, by one that its user distrusts, and in a folder that is gone', async () => {
    const at = await places();
    const own = join(process.env.CODEX_HOME!, 'config.toml');
    await writeFile(own, `${await readFile(own, 'utf8')}\n[projects.${JSON.stringify(at.loose)}]\ntrust_level = "untrusted"\n`);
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
    const at = await places();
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
