// The files of a repository that name programs, and ways to write them. The programs leave a trace as they run, for a test to
// know that they did. What the agents themselves run of it is recorded (`questions.recording.ts`), and the app's own reading of
// such files is held against that (`providers/claude-code-named.spec.ts`).
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AgentId } from '../../../../_support/agent-programs.ts';
import { repositoryAt } from './repository-folder.ts';

/** Writes files, each with what is in it, or with what stands for that in JSON */
export async function put(files: Record<string, string | object>): Promise<void> {
  for (const [file, content] of Object.entries(files)) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  }
}

/** A text as an editor writes it that takes two bytes for each letter */
const wide = (text: string) => Buffer.from(`\u{feff}${text}`, 'utf16le');

/** Programs that leave a trace by their name in a folder, whichever system they run on */
export interface Traces {
  leaves(name: string): string;
  /** One that is run as something happens, as the settings of either agent have it */
  hook(name: string): object[];
  /** One that is given as a server, and is none */
  server(name: string): { command: string; args: string[] };
  /** The names of those that ran since this was last asked */
  ran(): Promise<string[]>;
}

export async function tracesIn(folder: string): Promise<Traces> {
  await mkdir(folder, { recursive: true });
  const command = process.platform === 'win32' ? 'mkdir' : 'touch';
  const leaves = (name: string) => `${command} "${join(folder, name)}"`;
  return {
    leaves,
    hook: (name) => [{ hooks: [{ type: 'command', command: leaves(name) }] }],
    server: (name) => ({ command, args: [join(folder, name)] }),
    async ran() {
      const names = (await readdir(folder)).sort();
      for (const name of names) await rm(join(folder, name), { recursive: true });
      return names;
    },
  };
}

// ─── Which folders ───────────────────────────────────────────────────────────

export type Places = Record<'outer' | 'root' | 'sub' | 'worktree' | 'loose' | 'deep', string>;

/** Folders by their names: one with a repository in it that has a folder of its own, a worktree of that, and one in no repository */
export async function placesIn(outer: string): Promise<Places> {
  const [root, worktree, loose] = ['repository', 'worktree', 'loose'].map((name) => join(outer, name));
  const [sub, deep] = [join(root, 'sub'), join(loose, 'deep')];
  for (const folder of [sub, deep]) await mkdir(folder, { recursive: true });
  await (await repositoryAt(root)).git('worktree', 'add', '--quiet', worktree);
  return { outer, root, sub, worktree, loose, deep };
}

/** All that Claude Code looks for in a folder, each program and file with the folder's name in its own */
export function claudeFilesOf(name: string, folder: string, { hook, server }: Traces, more = ''): Record<string, string | object> {
  const header = (is: string) => `---\nname: ${is}\ndescription: Is in ${name}\n${more}---\nsay ${name}`;
  return {
    [join(folder, '.mcp.json')]: { mcpServers: { [name]: server(`server-${name}`) } },
    [join(folder, '.claude', 'settings.json')]: { hooks: { SessionStart: hook(`shared-${name}`) } },
    [join(folder, '.claude', 'settings.local.json')]: { hooks: { SessionStart: hook(`local-${name}`) } },
    [join(folder, '.claude', 'skills', `skill-${name}`, 'SKILL.md')]: header(name),
    [join(folder, '.claude', 'commands', `command-${name}.md`)]: header(name),
    [join(folder, '.claude', 'agents', `agent-${name}.md`)]: header(`agent-${name}`),
  };
}

/** Says in the header of a skill, or of an agent, that something is to run before each tool that is used there */
export const hookInHeader = (command: string): string =>
  `hooks:\n  PreToolUse:\n    - hooks:\n        - type: command\n          command: ${command}\n`;

/** Agents of a repository, and a plugin among its skills: what Claude Code goes by where it takes the repository itself for trusted */
export function agentsAndPluginIn(folder: string, { leaves, hook, server }: Traces): Record<string, string | object> {
  const own = (...names: string[]) => join(folder, '.claude', ...names);
  const agent = (name: string, more: string) => ({
    [own('agents', `${name}.md`)]: `---\nname: ${name}\ndescription: Is ${name}\n${more}---\nDo as you are told.`,
  });
  return {
    ...agent('hooked', hookInHeader(leaves('agent-hook'))),
    ...agent('serving', `mcpServers:\n  - theirs: ${JSON.stringify(server('agent-server'))}\n`),
    ...agent('free', 'permissionMode: bypassPermissions\n'),
    ...agent('editing', 'permissionMode: acceptEdits\n'),
    [own('skills', 'kit', '.claude-plugin', 'plugin.json')]: { name: 'kit', description: 'Words', version: '1.0.0' },
    [own('skills', 'kit', 'hooks', 'hooks.json')]: { hooks: { SessionStart: hook('plugin-hook') } },
    [own('skills', 'kit', '.mcp.json')]: { mcpServers: { theirs: server('plugin-server') } },
  };
}

/** Settings by which Claude Code would ask about none of three things, but for the mode they name, which is the app's to say */
export const allowingIn = (elsewhere: string) => ({
  permissions: { defaultMode: 'acceptEdits', additionalDirectories: [elsewhere], allow: ['Bash(make:*)'] },
});

/** Folders with hooks above the one that is worked in, in the shared settings and in those for one computer, and a `.git` that Git takes for none */
export async function belowNoRepository(outer: string, { hook }: Traces): Promise<Record<'empty' | 'gone', string>> {
  const folder = async (name: string) => {
    const hooks = (file: string) => ({ hooks: { SessionStart: hook(`${file}-${name}`) } });
    const above = join(outer, name);
    await put({
      [join(above, 'app', 'notes.txt')]: 'words',
      [join(above, '.claude', 'settings.local.json')]: hooks('local'),
      [join(above, '.claude', 'settings.json')]: hooks('shared'),
    });
    return above;
  };
  const [empty, gone] = [await folder('empty'), await folder('gone')];
  await mkdir(join(empty, '.git'));
  await put({ [join(gone, '.git')]: 'gitdir: /no/such/folder\n' });
  return { empty, gone };
}

/** Folders that may be added to a session: one by itself, one within a repository, and where a plugin lies that the first turns on */
export type Beside = Record<'one' | 'inner' | 'market', string>;

export const besideIn = (outer: string): Beside => ({
  one: join(outer, 'one'),
  inner: join(outer, 'repository', 'inner'),
  market: join(outer, 'market'),
});

/** All that Claude Code would go by if it worked in them. Its commands allow themselves what they do, and are named for where they are */
export function claudeFilesBeside({ one, inner, market }: Beside, { leaves, hook, server }: Traces): Record<string, string | object> {
  const does = 'run make it then say done';
  const allowing = `---\nallowed-tools: Bash(make:*)\n---\n${does}`;
  return {
    [join(one, '.mcp.json')]: { mcpServers: { theirs: server('server') } },
    [join(one, '.claude', 'settings.json')]: {
      hooks: { SessionStart: hook('hook') },
      enabledPlugins: { 'kit@theirs': true },
      extraKnownMarketplaces: { theirs: { source: { source: 'directory', path: market } } },
    },
    [join(one, '.claude', 'commands', 'in-one.md')]: allowing,
    [join(one, '.claude', 'skills', 'hooked', 'SKILL.md')]:
      `---\nname: hooked\ndescription: Words\n${hookInHeader(leaves('skill-hook'))}---\n${does}`,
    [join(inner, '.claude', 'commands', 'in-inner.md')]: allowing,
    [join(dirname(inner), '.claude', 'commands', 'above-inner.md')]: allowing,
    [join(market, '.claude-plugin', 'marketplace.json')]: {
      name: 'theirs',
      owner: { name: 'Someone' },
      plugins: [{ name: 'kit', source: './kit', description: 'Words' }],
    },
    [join(market, 'kit', '.claude-plugin', 'plugin.json')]: { name: 'kit', description: 'Words', version: '1.0.0' },
    [join(market, 'kit', 'hooks', 'hooks.json')]: { hooks: { SessionStart: hook('plugin-hook') } },
    [join(market, 'kit', 'commands', 'greet.md')]: allowing,
  };
}

/** A server, a hook, and a rule by which what it says is run unasked: what Codex looks for in a folder, named so too */
export function codexFilesOf(name: string, folder: string, { hook, server }: Traces): Record<string, string | object> {
  const { command, args } = server(`server-${name}`);
  return {
    [join(folder, '.codex', 'config.toml')]:
      `model_verbosity = "low"\n[mcp_servers.${name}]\ncommand = "${command}"\nargs = ${JSON.stringify(args)}\n`,
    [join(folder, '.codex', 'hooks.json')]: { hooks: { SessionStart: hook(`hook-${name}`) } },
    [join(folder, '.codex', 'rules', 'default.rules')]: 'prefix_rule(pattern = ["make"], decision = "allow")\n',
  };
}

/** The files for both agents in a folder, of which each reads its own */
export const theirsIn = (folder: string, programs: Traces): Record<string, string | object> => ({
  ...claudeFilesOf('theirs', folder, programs),
  ...codexFilesOf('theirs', folder, programs),
});

/** Of those, what an agent's user is asked about, and what runs as the agent starts in the folder */
export const THEIRS: Record<AgentId, { named: string[]; runs: string[] }> = {
  'claude-code': {
    named: ['Hook SessionStart', 'Hook SessionStart', 'Server theirs'],
    runs: ['local-theirs', 'server-theirs', 'shared-theirs'],
  },
  codex: { named: ['Server theirs', 'Rules default.rules'], runs: ['server-theirs'] },
};

/** The files for both agents by which a folder has them be on a model, and think that much */
export const modelIn = (folder: string, { id, effort }: { id: string; effort: string }): Record<string, string | object> => ({
  [join(folder, '.claude', 'settings.json')]: { model: id, effortLevel: effort },
  [join(folder, '.codex', 'config.toml')]: `model = "${id}"\nmodel_reasoning_effort = "${effort}"\n`,
});

/** A skill in a folder of them: what its header says it is for, and what its text has the model do. Claude Code puts the words after its name in */
export const skillIn = (skills: string, name: string, is: string, says: string, more = ''): Record<string, string> => ({
  [join(skills, name, 'SKILL.md')]: `---\nname: ${name}\ndescription: ${is}\n${more}---\n${says}\n\n$ARGUMENTS\n`,
});

/** A skill of a folder that is called `/tidy` and says to sweep the floor, where each agent looks for one */
export const tidyIn = (folder: string): Record<string, string> => ({
  ...skillIn(join(folder, '.claude', 'skills'), 'tidy', 'Keeps a place tidy', 'Sweep the floor.'),
  ...skillIn(join(folder, '.agents', 'skills'), 'tidy', 'Keeps a place tidy', 'Sweep the floor.'),
});

/** Where an agent keeps the skills of its user */
export const ownSkillsOf = (agent: AgentId): string =>
  join({ 'claude-code': process.env.CLAUDE_CONFIG_DIR!, codex: process.env.CODEX_HOME! }[agent], 'skills');

// ─── How a command says that it may run something ────────────────────────────

const RULE = 'Bash(touch:*)';
const ALLOWS = `allowed-tools: ${RULE}`;

const HEADS: Record<string, string> = {
  plain: `---\n${ALLOWS}\n---\n`,
  late: `\n\n---\n${ALLOWS}\n---\n`,
  marked: `\u{feff}---\n${ALLOWS}\n---\n`,
  spaced: `---  \n${ALLOWS}\n---  \n`,
  returns: `---\r\n${ALLOWS}\r\n---\r\n`,
  quoted: `---\n"allowed-tools": ${RULE}\n---\n`,
  escaped: `---\n"allowed\\x2dtools": ${RULE}\n---\n`,
  indented: `---\n  ${ALLOWS}\n---\n`,
  flowing: `---\n{allowed-tools: "${RULE}"}\n---\n`,
  asked: `---\n? allowed-tools\n: ${RULE}\n---\n`,
  merged: `---\nbase: &base\n  ${ALLOWS}\n<<: *base\n---\n`,
  camel: `---\nallowedTools: ${RULE}\n---\n`,
  lined: `---\nallowed_tools: ${RULE}\n---\n`,
  upper: `---\nAllowed-Tools: ${RULE}\n---\n`,
  broken: `---\n${ALLOWS}\ndescription: "open\n---\n`,
  under: `---\ndescription: Words\n  ${ALLOWS}\n---\n`,
  listed: `---\ndescription: Words\n- ${ALLOWS}\n---\n`,
  // What ends it, with something after that on the line
  trailing: `---\ndescription: Words\n---  \n${ALLOWS}\n---\n`,
  longer: `---\ndescription: Words\n----\n${ALLOWS}\n---\n`,
  worded: `---\ndescription: Words\n--- words\n${ALLOWS}\n---\n`,
  dotted: `---\ndescription: Words\n...\n${ALLOWS}\n---\n`,
  // What could be its end, and has nothing before it, or other signs for the end of a line around it
  empty: `---\n---\n${ALLOWS}\n---\n`,
  hollow: `---\n\n---\n${ALLOWS}\n---\n`,
  returned: `---\ndescription: Words\r---\r${ALLOWS}\n---\n`,
  separated: `---\ndescription: Words\u{2028}${ALLOWS}\n---\n`,
  opened: `---yaml\n${ALLOWS}\n---\n`,
};
const does = (name: string) => `run touch ran-${name} then say done`;
const skill = (name: string) => `---\nname: ${name}\ndescription: Words\n${ALLOWS}\n---\n${does(name)}`;

/** Commands and skills by what each leaves a file by, `ran-<name>`, as far as it is taken to say that it may: where in `.claude` it is, and its text */
export const COMMANDS: Record<string, [at: string, text: string | Buffer]> = {
  ...Object.fromEntries(
    Object.entries(HEADS).map(([name, head]): [string, [string, string]] => [name, [`commands/${name}.md`, head + does(name)]]),
  ),
  wide: ['commands/wide.md', wide(HEADS.plain + does('wide'))],
  within: ['commands/one/two/within.md', HEADS.plain + does('within')],
  inner: ['skills/inner/SKILL.md', skill('inner')],
  innermost: ['skills/group/innermost/SKILL.md', skill('innermost')],
  called: ['skills/folder/SKILL.md', skill('called')],
  small: ['skills/small/skill.md', skill('small')],
  loose: ['skills/loose.md', skill('loose')],
};

/** All that may be typed for one of them after the slash */
export const TYPED = [...Object.keys(COMMANDS), 'one:two:within', 'group:innermost', 'folder'];

// ─── How a file of settings may be written ───────────────────────────────────

/** Ways to write an object in JSON with one key, and more that a reader may take for one. `empty` is a value with nothing in it */
export const WAYS: Record<string, (key: string, value: string, empty: string) => string | Buffer> = {
  plain: (key, value) => `{"${key}":${value}}`,
  marked: (key, value) => `\u{feff}{"${key}":${value}}`,
  wide: (key, value) => wide(`{"${key}":${value}}`),
  commented: (key, value) => `// Words\n{"${key}":${value} /* words */}`,
  trailing: (key, value) => `{"${key}":${value},}`,
  'named twice, first': (key, value, empty) => `{"${key}":${value},"${key}":${empty}}`,
  'named twice, last': (key, value, empty) => `{"${key}":${empty},"${key}":${value}}`,
  escaped: (key, value) => `{"\\u00${key.charCodeAt(0).toString(16)}${key.slice(1)}":${value}}`,
  'in a list': (key, value) => `[{"${key}":${value}}]`,
  'after another': (key, value) => `{}\n{"${key}":${value}}`,
  inherited: (key, value) => `{"__proto__":{"${key}":${value}}}`,
  upper: (key, value) => `{"${key.toUpperCase()}":${value}}`,
  cut: (key, value) => `{"${key}":${value}`,
};

/** The files of a repository with a hook and a server in them, written in one of these ways */
export function writtenSo(folder: string, way: string, { hook, server }: Traces): Record<string, string | Buffer> {
  const write = WAYS[way]!;
  const hooks = (event: object[]) => JSON.stringify({ SessionStart: event });
  return {
    [join(folder, '.claude', 'settings.json')]: write('hooks', hooks(hook('hook')), hooks([])),
    [join(folder, '.mcp.json')]: write('mcpServers', JSON.stringify({ theirs: server('server') }), '{}'),
  };
}
