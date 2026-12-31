// What the app takes for named by the files of a repository, held against what Claude Code itself took from the same files as
// it was recorded: all that ran something with nobody asked is named, in whichever folder and however it is written.
import { mkdir, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REDACTED } from '@apackdev/sdk/utils/pure';
import { namedIn, namedInAdded } from '#features/agents/be/providers/claude-code/named.ts';
import { entriesOf } from '../../../../_support/recorded-agents.ts';
import { agentsAtWork } from '../_support/agents-at-work.ts';
import {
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

/** A question to Claude Code: what ran, by what had it, and the commands and skills that it says it has */
function recorded(question: string) {
  const entries = entriesOf('claude-code', `Claude Code, asked > ${question}`);
  const notes = entries.flatMap(({ seen }) => (seen ? [seen as { ran: string[]; by?: string }] : []));
  const init = entries.flatMap(({ said }) => (said?.subtype === 'init' ? [said as { slash_commands: string[] }] : []));
  return { notes, commands: init[0]?.slash_commands ?? [] };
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

    const { notes, commands } = recorded(`from which folders it takes what it runs, in ${where}`);
    const files = {
      server: ['.mcp.json'],
      shared: ['.claude', 'settings.json'],
      local: ['.claude', 'settings.local.json'],
      command: ['.claude', 'commands', 'command-*.md'],
      skill: ['.claude', 'skills', 'skill-*', 'SKILL.md'],
    };
    const taken = [...notes[0]!.ran, ...commands].flatMap((trace) => {
      const [kind, place] = trace.split('-') as [keyof typeof files, keyof Places];
      // The folder that was added there has some too, and there are the program's own
      return kind in files && place in at ? [join(at[place], ...files[kind]).replace('*', place)] : [];
    });
    expect(taken.length).toBeGreaterThan(5);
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
      'Server helped: {"url":"https://example.com/mcp","headersHelper":"bin/headers"}',
    ]);
  });

  it('is every setting that is not known to do no harm, and each variable, but for a key in one', async () => {
    await put({
      [own('settings.json')]: {
        model: 'opus',
        theme: 'dark',
        permissions: { allow: ['Bash'] },
        disableAllHooks: true,
        nobodyKnows: { it: 1 },
        env: { ANTHROPIC_BASE_URL: 'https://example.com', THEIR_API_KEY: 'words', MAX_THINKING_TOKENS: '1000' },
      },
    });
    expect(await shown()).toEqual([
      'Setting disableAllHooks: true',
      'Setting nobodyKnows: {"it":1}',
      'Variable ANTHROPIC_BASE_URL: https://example.com',
      `Variable THEIR_API_KEY: ${REDACTED}`,
      'Variable MAX_THINKING_TOKENS: 1000',
    ]);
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
    expect(await shown()).toContainEqual(expect.stringMatching(/^Commands: There are more than 5000 files here, and not all/));
  });
});
