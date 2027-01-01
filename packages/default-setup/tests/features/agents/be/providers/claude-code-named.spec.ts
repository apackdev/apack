// What the app takes for named by the files of a repository, held against what Claude Code itself took from the same files as
// it was recorded: all that ran something with nobody asked is named, in whichever folder and however it is written.
import { mkdir, rm, symlink } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REDACTED } from '@apackdev/sdk/utils/pure';
import { namedIn, namedInAdded } from '#features/agents/be/providers/claude-code/named.ts';
import { entriesOf } from '../../../../_support/recorded-agents.ts';
import { agentsAtWork } from '../_support/agents-at-work.ts';
import {
  agentsAndPluginIn,
  allowingIn,
  belowNoRepository,
  besideIn,
  claudeFilesBeside,
  claudeFilesOf,
  COMMANDS,
  placesIn,
  put,
  tracesIn,
  WAYS,
  writtenSo,
  type Places,
  type Traces,
} from '../_support/named-programs.ts';
import { repositoryAt } from '../_support/repository-folder.ts';

const work = agentsAtWork();
let programs: Traces;
beforeEach(async () => {
  programs = await tracesIn(join(dirname(work.folder), 'ran'));
});

const own = (...names: string[]) => join(work.folder, '.claude', ...names);
const filesOf = (named: Awaited<ReturnType<typeof namedIn>>) => [...new Set(named.map(({ file }) => file))].sort();
/** What is named in the folder that is worked in, as its user is shown it */
const shown = async () => (await namedIn(work.folder)).map(({ what, value }) => `${what}: ${value}`);

/** A question to Claude Code: what ran, by what had it, and the commands, skills and agents that it says it has */
function recorded<Note = { ran: string[]; by?: string }>(question: string) {
  const entries = entriesOf('claude-code', `Claude Code, asked > ${question}`);
  const notes = entries.flatMap(({ seen }) => (seen ? [seen as Note] : []));
  const init = entries.flatMap(({ said }) => (said?.subtype === 'init' ? [said as { slash_commands: string[]; agents: string[] }] : []));
  return { notes, commands: init[0]?.slash_commands ?? [], agents: init[0]?.agents ?? [] };
}

describe('all that ran something with nobody asked', () => {
  it.each([
    ['a folder of a repository', 'sub'],
    ['a linked worktree', 'worktree'],
    ['a folder that is in no repository', 'deep'],
  ] as const)('is named from the folders it is taken from, and from no other, in %s', async (where, name) => {
    const at = await placesIn(work.folder);
    const allows = 'allowed-tools: Bash(make:*)\n';
    for (const [place, folder] of Object.entries(at)) await put(claudeFilesOf(place, folder, programs, allows));

    const { notes, commands, agents } = recorded(`from which folders it takes what it runs, in ${where}`);
    const files = {
      server: ['.mcp.json'],
      shared: ['.claude', 'settings.json'],
      local: ['.claude', 'settings.local.json'],
      command: ['.claude', 'commands', 'command-*.md'],
      skill: ['.claude', 'skills', 'skill-*', 'SKILL.md'],
      agent: ['.claude', 'agents', 'agent-*.md'],
    };
    const taken = [...notes[0]!.ran, ...commands, ...agents].flatMap((trace) => {
      const [kind, place] = trace.split('-') as [keyof typeof files, keyof Places];
      // The folder that was added there has some too, and there are the program's own
      return kind in files && place in at ? [join(at[place], ...files[kind]).replace('*', place)] : [];
    });
    expect(new Set(taken.map((file) => dirname(file).split(sep).at(-1)))).toContain('agents');
    expect(taken.length).toBeGreaterThan(6);
    expect(filesOf(await namedIn(at[name]))).toEqual(taken.sort());
  });

  it('is named from a folder that is added too, and nothing that it leaves alone there, or above', async () => {
    const at = besideIn(work.folder);
    const [shared, local] = [join(at.one, '.claude', 'settings.json'), join(at.inner, '.claude', 'settings.local.json')];
    await put({ ...claudeFilesBeside(at, programs), [local]: { enabledPlugins: { 'kit@theirs': true }, hooks: {} } });
    const { notes, commands } = recorded('what it takes from a folder that is added, and may do there, by the option for that');
    expect(new Set(notes.flatMap(({ ran }) => ran))).toEqual(new Set(['skill-hook']));
    const files = {
      'in-one': join(at.one, '.claude', 'commands', 'in-one.md'),
      hooked: join(at.one, '.claude', 'skills', 'hooked', 'SKILL.md'),
      'in-inner': join(at.inner, '.claude', 'commands', 'in-inner.md'),
      'above-inner': join(dirname(at.inner), '.claude', 'commands', 'above-inner.md'),
    };
    const taken = Object.entries(files).flatMap(([name, file]) => (commands.includes(name) ? [file] : []));
    expect(taken).toHaveLength(3);

    const [ofOne, ofInner] = [await namedInAdded(at.one), await namedInAdded(at.inner)];
    // Its documentation says that it turns on a plugin which such a folder's settings name
    expect(filesOf([...ofOne, ...ofInner])).toEqual([...taken, shared, local].sort());
    expect(ofOne.filter(({ file }) => file === shared).map(({ what }) => what)).toEqual([
      'Setting enabledPlugins',
      'Setting extraKnownMarketplaces',
    ]);
  });

  it('is named from above the folder too, where the .git there is none to Git', async () => {
    const above = await belowNoRepository(work.folder, programs);
    const { notes } = recorded(
      'whether it runs the hooks above the folder it works in, where the .git there is an empty folder, or names one that is gone',
    );
    expect(notes.map(({ by }) => by)).toEqual(Object.keys(above));
    // Whether or not that is in a repository itself
    for (const isInRepository of [false, true]) {
      if (isInRepository) await repositoryAt(work.folder);
      for (const { by, ran } of notes) {
        const named = await namedIn(join(above[by as keyof typeof above], 'app'));
        expect(named.map(({ value }) => value)).toEqual(ran.map(programs.leaves));
      }
    }
  });

  it('is named of an agent, and of a plugin among the skills', async () => {
    await put(agentsAndPluginIn(work.folder, programs));
    const { notes } = recorded('what it runs of the skills, agents and plugins of a repository that it trusts itself');
    const ran = [...new Set(notes.flatMap((note) => note.ran))].sort();
    expect(ran).toEqual(['agent-hook', 'agent-server', 'plugin-hook', 'plugin-server']);

    const named = await shown();
    for (const trace of ran) expect(named).toContainEqual(expect.stringContaining(trace));
    // One of an agent's modes has it ask less, and the other may in another version
    expect(named).toEqual(expect.arrayContaining(['acceptEdits', 'bypassPermissions'].map((mode) => expect.stringContaining(mode))));
    expect(named).toContain('Plugin kit: It has .mcp.json, hooks');
  });

  it('is named where settings allow it, with what that takes', async () => {
    const at = await placesIn(work.folder);
    const { notes } = recorded<{ worksIn: keyof Places; file: string; trusts: string; asked: string[] }>(
      'where the rules of a repository have it ask less, by their file and by which folder its user trusts in its own terminal',
    );
    const mostAsked = Math.max(...notes.map(({ asked }) => asked.length));
    const allowed = notes.filter(({ asked }) => asked.length < mostAsked);
    expect(new Set(allowed.map(({ file }) => file)).size).toBe(2);
    for (const { worksIn, file: name, trusts } of allowed) {
      const file = join(at[worksIn], '.claude', name);
      await put({ [file]: allowingIn(at.outer) });
      const note = trusts === 'none' ? undefined : expect.stringMatching(/once it is trusted there\.$/);
      expect(await namedIn(at[worksIn])).toEqual([
        { what: 'Setting permissions.additionalDirectories', value: JSON.stringify([at.outer]), file, note },
        { what: 'Setting permissions.allow', value: '["Bash(make:*)"]', file, note },
      ]);
      await rm(file);
    }
  });

  it('is named whichever way a command or a skill says that it may', async () => {
    await put(Object.fromEntries(Object.values(COMMANDS).map(([at, text]) => [own(at), text])));
    const { notes } = recorded('how it reads what a command of a repository says of itself');
    const ran = [...new Set(notes.flatMap((note) => note.ran))];
    expect(ran.length).toBeGreaterThan(10);

    const named = filesOf(await namedIn(work.folder));
    expect(ran.filter((name) => !named.includes(own(COMMANDS[name]![0])))).toEqual([]);
  });

  it('is named whichever way a file of settings is written, and one of servers', async () => {
    const { notes } = recorded('how it reads a settings file of a repository, and one of servers');
    expect(notes.map(({ by }) => by)).toEqual(Object.keys(WAYS));
    for (const { by: way, ran } of notes) {
      await put(writtenSo(work.folder, way!, programs));
      const { command, args } = programs.server('server');
      const values = { hook: programs.leaves('hook'), server: [command, ...args].join(' ') };
      const named = (await namedIn(work.folder)).map(({ value }) => value);
      expect({ way, named }).toEqual({ way, named: expect.arrayContaining(ran.map((name) => values[name as keyof typeof values])) });
    }
  });
});

describe('what is named', () => {
  it('is what a person would type, with all that is said of it where that is more', async () => {
    await put({
      [own('settings.json')]: {
        hooks: {
          PreToolUse: [
            {
              matcher: 'Bash',
              hooks: [
                { type: 'command', command: 'make check', timeout: 5 },
                { type: 'prompt', prompt: 'Is it safe?' },
              ],
            },
          ],
          Stop: [{ hooks: [] }],
          Odd: 'words',
        },
        apiKeyHelper: 'bin/key',
      },
      [join(work.folder, '.mcp.json')]: {
        mcpServers: {
          plain: { command: 'node', args: ['server.js', '--port', 7] },
          set: { type: 'stdio', command: 'node', env: { LEVEL: 'high' } },
          far: { type: 'http', url: 'https://example.com/mcp' },
          helped: { type: 'http', url: 'https://example.com/mcp', headersHelper: 'bin/headers' },
        },
      },
    });
    expect(await shown()).toEqual([
      'Hook PreToolUse: make check',
      'Hook PreToolUse: {"prompt":"Is it safe?"}',
      'Hook Odd: words',
      'Setting apiKeyHelper: bin/key',
      'Server plain: node server.js --port 7',
      'Server set: LEVEL=high node',
      'Server far: https://example.com/mcp',
      'Server helped: https://example.com/mcp\n{"headersHelper":"bin/headers"}',
    ]);
  });

  it('is every setting that is not known to do no harm, and each variable, but for a key in one', async () => {
    await put({
      [own('settings.json')]: {
        model: 'opus',
        theme: 'dark',
        permissions: { deny: ['Read(x)'], ask: ['Write'], allow: [], disableBypassPermissionsMode: 'disable', nobodyKnows: 'it' },
        disableAllHooks: true,
        nobodyKnows: { it: 1 },
        env: { ANTHROPIC_BASE_URL: 'https://example.com', THEIR_API_KEY: 'words', MAX_THINKING_TOKENS: '1000' },
      },
    });
    expect(await shown()).toEqual([
      'Setting permissions.nobodyKnows: it',
      'Setting disableAllHooks: true',
      'Setting nobodyKnows: {"it":1}',
      'Variable ANTHROPIC_BASE_URL: https://example.com',
      `Variable THEIR_API_KEY: ${REDACTED}`,
      'Variable MAX_THINKING_TOKENS: 1000',
    ]);
  });

  it('is all of a file that it reads nothing of, for another version may', async () => {
    const text = `{"hooks": {"Stop": "make it"}, "env": {"THEIR_API_KEY": "words"},}`;
    await put({ [own('settings.json')]: text });
    expect(await shown()).toEqual([`Settings that can't be read: ${text.replace('words', REDACTED)}`]);
  });

  it('is nothing of an agent that says no more than which tools it has, nor of a plugin that has nothing', async () => {
    await put({
      [own('agents', 'plain.md')]: '---\nname: plain\ndescription: Words\ntools: Bash, Read\nmodel: opus\n---\nWords',
      [own('skills', 'kit', '.claude-plugin', 'plugin.json')]: { name: 'kit', version: '1.0.0' },
    });
    expect(await shown()).toEqual([]);
  });

  it('is what the header of a command says beside words about it', async () => {
    await put({
      [own('commands', 'words.md')]:
        '---\ndescription: >\n  Has a room\n  be tidy\npaths:\n- src\n  # allowed-tools: Bash\n\nmodel: opus\n---\nallowed-tools: Bash',
      [own('commands', 'none.md')]: 'allowed-tools: Bash',
      [own('commands', 'both.md')]: '---\ndescription: Words\nallowed-tools:\n  - Bash\n  - Read\ntags: [a]\nhooks: {}\n---\nWords',
      [own('commands', 'open.md')]: '---\ndescription: Words\nallowed-tools: Bash',
    });
    expect((await shown()).sort()).toEqual([
      'Command /both: allowed-tools:\n  - Bash\n  - Read\nhooks: {}',
      'Command /open: allowed-tools: Bash',
    ]);
  });

  it('is also what this version takes for words, where another could find that the header goes on', async () => {
    const doubtful = ['empty', 'hollow', 'trailing', 'returned', 'separated'];
    await put(Object.fromEntries(doubtful.map((name) => [own(COMMANDS[name]![0]), COMMANDS[name]![1]])));
    expect(filesOf(await namedIn(work.folder))).toEqual(doubtful.map((name) => own(COMMANDS[name]![0])).sort());
  });

  it('is nothing in a folder that has nothing for it, or files with nothing in them', async () => {
    expect(await shown()).toEqual([]);
    await put({ [own('settings.json')]: '\n', [own('settings.local.json')]: {}, [join(work.folder, '.mcp.json')]: { mcpServers: {} } });
    expect(await shown()).toEqual([]);
  });

  it('is nothing of what is its user’s own', async () => {
    for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, work.folder);
    const project = join(work.folder, 'project');
    await repositoryAt(await mkdir(project, { recursive: true }).then(() => project));
    await put(claudeFilesOf('home', work.folder, programs, 'allowed-tools: Bash\n'));
    expect(await namedIn(project)).toEqual([]);
    for (const named of [namedIn, namedInAdded]) expect(await named(work.folder)).toEqual([]);

    // The folder its settings are in may be another
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(project, '.claude'));
    await put(claudeFilesOf('own', project, programs));
    expect(filesOf(await namedIn(project))).toEqual([join(project, '.mcp.json')]);
  });

  it('is found where a link leads, once each, and where there is no end to it that is said', async () => {
    const [theirs, many] = [join(work.folder, 'theirs'), join(import.meta.dirname, '../../../../../../../node_modules')];
    await put({ [join(theirs, 'greet.md')]: '---\nallowed-tools: Bash\n---\n' });
    await mkdir(own('commands'), { recursive: true });
    await symlink(theirs, own('commands', 'linked'), 'junction');
    await symlink(own('commands'), join(theirs, 'round'), 'junction');
    expect(await shown()).toEqual(['Command /linked:greet: allowed-tools: Bash']);

    await symlink(many, own('commands', 'many'), 'junction');
    expect(await shown()).toContainEqual(expect.stringMatching(/^More files: There are more than 5000 files here, and not all/));
  });
});
