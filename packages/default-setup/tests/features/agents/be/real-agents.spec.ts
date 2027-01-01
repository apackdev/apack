// What a recording of the real agents rests on (`tests/_support/real-agents`), tried with a program that is neither of them: it
// sees what it is started with, what it may do and whom it reaches, and says so.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAgent, startAgent } from '#features/agents/be/agent-process.ts';
import { claude, claudeEnv } from '#features/agents/be/providers/claude-code/program.ts';
import { codex } from '#features/agents/be/providers/codex/program.ts';
import { settingsOf } from '#generated/settings.ts';
import { AGENT_IDS, readJournal, type AgentId } from '../../../_support/agent-programs.ts';
import { installRealAgents, type RealAgents } from '../../../_support/real-agents/install.ts';
import { cleaned, dropUnnamed } from '../../../_support/real-agents/recording.ts';

/** Does what each line that it is told says, one after the other, and says how that went. Run once, it does so with what it is piped */
const PROGRAM = `
const { execFileSync } = require('node:child_process');
const { readdirSync, readFileSync, writeFileSync } = require('node:fs');
const does = {
  env: () => process.env,
  args: () => ({ args: process.argv.slice(2), cwd: process.cwd() }),
  read: (file) => readFileSync(file, 'utf8'),
  list: (folder) => readdirSync(folder),
  write: (file) => writeFileSync(file, 'written'),
  run: (command, ...args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }),
  reach: (url) => fetch(url, { signal: AbortSignal.timeout(20_000) }).then(({ status }) => status),
  complain: (text) => void process.stderr.write(text),
  ends: (how) => (Number.isNaN(Number(how)) ? process.kill(process.pid, how) : process.exit(Number(how))),
};
const say = (value) => process.stdout.write(value + '\\n');
const reason = (error) => (error.cause ?? error).code ?? String(error);
let rest = '';
let turn = Promise.resolve();
if (process.argv.includes('--version')) say('9.8.7 (A program)');
process.stdin.on('data', (chunk) => {
  const lines = (rest + chunk).split('\\n');
  rest = lines.pop();
  for (const line of lines) {
    const { what, with: given = [] } = JSON.parse(line);
    turn = turn.then(() => does[what](...given)).then((did) => ({ did }), (error) => ({ failed: reason(error) })).then((said) => say(JSON.stringify(said)));
  }
});
`;

let whole: string;
let stage: string;
/** The home folder of whoever runs a recording, as far as this one knows */
let home: string;
let agents: RealAgents;

/**
 * A group of cases that start a program, each on a stage of its own. A Mac's system alone can keep a program from what is not its
 * own, so a recording is made there
 */
const describeOnStage = (name: string, cases: () => void) =>
  describe.runIf(process.platform === 'darwin')(name, () => {
    beforeEach(async () => {
      whole = realpathSync(mkdtempSync(join(tmpdir(), 'recording-')));
      [stage, home] = ['agents-1', 'person'].map((name) => join(whole, name));
      for (const folder of [stage, home, ...['project', 'claude-home', 'codex-home'].map((name) => join(stage, name))]) mkdirSync(folder);
      mkdirSync(join(home, 'programs'));
      for (const folder of [home, whole]) writeFileSync(join(folder, 'secret.txt'), 'hunter2');
      const file = join(home, 'programs', 'program.cjs');
      writeFileSync(file, PROGRAM);
      const program = { command: process.execPath, before: [file], version: '9.8.7' };
      agents = await installRealAgents(stage, {
        programs: { 'claude-code': program, codex: program },
        person: { names: ['ada', 'Adas-Mac'], home, host: 'Adas-Mac.local' },
        stages: whole,
        raw: join(whole, 'raw'),
        recorded: join(whole, 'recorded'),
      });
      for (const id of AGENT_IDS) settingsOf('agents').set({ path: ['agents', id], value: { program: agents.paths[id] } });
    });
    afterEach(() => {
      agents.close();
      vi.unstubAllEnvs();
      rmSync(whole, { recursive: true });
    });
    cases();
  });

const folder = () => join(stage, 'project');
const TALKS = { 'claude-code': ['--input-format', 'stream-json'], codex: ['app-server'] };

/** What came of something that it was to do */
interface Done {
  did?: unknown;
  failed?: string;
}

type Asked = [what: string, ...given: string[]];

/** Has it do each thing in the project, and answers what came of them */
const doing = (id: AgentId, ...asked: Asked[]) => doingIn(folder(), id, ...asked);
async function doingIn(cwd: string | undefined, id: AgentId, ...asked: Asked[]): Promise<Done[]> {
  const started = await startAgent(id === 'codex' ? codex : claude, TALKS[id], { cwd, env: id === 'codex' ? {} : claudeEnv });
  for (const [what, ...given] of asked) started.write({ what, with: given });
  const said: Done[] = [];
  for await (const line of started.lines) {
    said.push(line as Done);
    if (said.length === asked.length) break;
  }
  await started.close();
  return said;
}

describeOnStage('a program that is recorded', () => {
  it('is started as the app starts it, with nothing of the environment that the app is in', async () => {
    vi.stubEnv('A_KEY_OF_THEIRS', 'hunter2');
    for (const id of AGENT_IDS) {
      const [{ did }, { did: given }] = await doing(id, ['args'], ['env']);
      expect(did).toEqual({ args: TALKS[id], cwd: folder() });
      const env = given as Record<string, string>;
      expect(env).toMatchObject({
        HOME: join(stage, 'home'),
        USER: 'somebody',
        TMPDIR: `${stage}/tmp/`,
        HTTPS_PROXY: expect.stringContaining('127.0.0.1'),
      });
      expect(JSON.stringify(env)).not.toMatch(/hunter2|VITEST/);
      expect(env.ENABLE_TOOL_SEARCH).toBe(id === 'codex' ? undefined : 'false');
      expect(env.PATH.split(':')[0]).toBe(join(stage, 'bin'));
    }
  });

  it('is in its home where the app starts it in no folder, and not in the one that the app is in', async () => {
    const cwd = join(stage, 'home');
    expect(await doingIn(undefined, 'codex', ['args'])).toEqual([{ did: { args: TALKS.codex, cwd } }]);
    expect(agents.journal()[0]).toMatchObject({ agent: 'codex', cwd });
  });

  it('has what it is told and says written down, the one before it is told and the other before it is heard', async () => {
    const journal = join(stage, 'agents', 'journal.jsonl');
    const [{ did }] = await doing('codex', ['read', journal]);
    expect(
      (did as string)
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as unknown),
    ).toMatchObject([{ agent: 'codex', args: ['app-server'], cwd: folder() }, { told: { what: 'read', with: [journal] } }]);
    expect(agents.journal().slice(2)).toMatchObject([{ said: { did } }, { ended: { code: 0, signal: null } }]);
  });

  it('has what it complains of written down as well, by the line', async () => {
    await doing('codex', ['complain', 'at one thing\nand at anoth'], ['complain', 'er']);
    expect(agents.journal().filter((entry) => 'complained' in entry)).toMatchObject([
      { complained: 'at one thing' },
      { complained: 'and at another' },
    ]);
  });

  it('is run once for what it prints, on all that it is given', async () => {
    const given = `${JSON.stringify({ what: 'args' })}\n`.repeat(3_000);
    const printed = await runAgent(claude, ['-p', '--version'], { cwd: folder(), input: given });
    expect(printed.split('\n')).toHaveLength(3_001);
    expect(agents.journal()).toMatchObject([
      { args: ['-p', '--version'] },
      { asked: given },
      { printed: `${printed}\n` },
      { ended: { code: 0 } },
    ]);
  });

  it('ends as it does by itself, and once the app has it end', async () => {
    const start = () => startAgent(codex, ['app-server'], { cwd: folder() });
    const [one, two, three] = await Promise.all([start(), start(), start()]);
    one.write({ what: 'ends', with: ['3'] });
    two.write({ what: 'ends', with: ['SIGKILL'] });
    three.write({ what: 'args' });
    for await (const _ of three.lines) break;
    three.kill();
    expect(await Promise.all([one.gone, two.gone, three.gone])).toMatchObject([
      { exitCode: 3, signal: null },
      { exitCode: null, signal: 'SIGKILL' },
      { exitCode: null, signal: 'SIGTERM' },
    ]);
  });

  it('reads nothing of the person, writes in the stage alone and reaches nobody but its model', async () => {
    const refused = { failed: 'EPERM' };
    const [{ did }] = await doing('claude-code', ['env']);
    const { ANTHROPIC_BASE_URL: model } = did as Record<string, string>;
    const said = await doing(
      'claude-code',
      ['read', join(home, 'secret.txt')],
      ['read', join(whole, 'secret.txt')],
      ['list', home],
      ['write', join(home, 'new.txt')],
      ['write', join(whole, 'new.txt')],
      ['write', join(stage, 'project', 'new.txt')],
      ['run', '/usr/bin/open', '-h'],
      ['run', '/bin/cat', '/etc/shells'],
      ['reach', 'http://192.0.2.1/'],
      ['reach', `${model}/v1/models`],
    );
    expect(said).toEqual([
      refused,
      refused,
      refused,
      refused,
      refused,
      {},
      refused,
      { did: expect.stringContaining('/bin/zsh') },
      refused,
      { did: 404 },
    ]);
    expect(existsSync(join(whole, 'new.txt'))).toBe(false);
  });

  it("finds the commands that a script has it run, and none by which it would reach what is the person's", async () => {
    // Asked for what would touch nothing of theirs either, if one of these were the system's own
    const said = await doing(
      'codex',
      ['run', 'make', 'tides'],
      ['run', '/bin/zsh', '-lc', 'make waves'],
      ['run', 'security', 'help'],
      ['run', 'osascript', '-e', '1'],
    );
    expect(said).toMatchObject([
      { did: 'ran make tides\n' },
      { did: 'ran make waves\n' },
      { failed: expect.anything() },
      { failed: expect.anything() },
    ]);
  });

  it("has a git that isn't the one of the system, which would write beside the stage", async () => {
    const said = await doing('claude-code', ['run', 'which', 'git'], ['run', 'git', '--version']);
    expect(said).toEqual([{ did: `${join(stage, 'bin', 'git')}\n` }, { did: expect.stringMatching(/^git version/) }]);
  });

  it('has its home made for it, and is not installed where there is one', async () => {
    expect(readdirSync(join(stage, 'home'))).toEqual(['.zprofile']);
    await expect(installRealAgents(stage, {} as never)).rejects.toThrow('EEXIST');
  });
});

describeOnStage('what is kept of a case', () => {
  it('is every line, in a file by the agent, its version and the name of the case', async () => {
    await doing('codex', ['args']);
    agents.note({ files: ['a.txt'] });
    agents.record('Codex > a turn > is heard: "as it is"');
    const read = (kind: string) => readJournal<unknown>(join(whole, kind, 'codex', '9.8.7', 'codex-a-turn-is-heard-as-it-is.jsonl'));
    expect(read('raw')).toHaveLength(5);
    expect(read('recorded')).toEqual([
      { process: 1, agent: 'codex', args: ['app-server'], cwd: '<project>' },
      { process: 1, told: { what: 'args', with: [] } },
      { process: 1, said: { did: { args: ['app-server'], cwd: '<project>' } } },
      { process: 1, ended: { code: 0, signal: null } },
      { seen: { files: ['a.txt'] } },
    ]);
  });

  it('is in a file of its own however long its name is', async () => {
    await doing('codex', ['args']);
    const names = ['one', 'two'].map((end) => `Codex > ${'a long name '.repeat(20)}${end}`);
    for (const name of names) agents.record(name);
    const files = readdirSync(join(whole, 'recorded', 'codex', '9.8.7'));
    expect(files).toHaveLength(names.length);
    for (const file of files) expect(file.length).toBeLessThan(90);
  });

  it('is nothing where no agent took part', () => {
    agents.record('A case that starts none');
    expect(existsSync(join(whole, 'raw'))).toBe(false);
  });

  it('has a long line in a file of its own, which each case names that has it', async () => {
    const said = { commands: Array.from({ length: 300 }, (_, index) => `/command-${index}`) };
    for (const name of ['One', 'Two']) {
      agents.note(said);
      await doing('codex', ['args']);
      agents.record(name);
    }
    const at = join(whole, 'recorded', 'codex', '9.8.7');
    const [file, ...others] = readdirSync(join(at, 'long'));
    expect(others).toEqual([]);
    expect(readJournal(join(at, 'long', file))).toEqual([{ seen: said }]);
    for (const name of ['one', 'two']) expect(readJournal(join(at, `${name}.jsonl`))).toContainEqual({ long: `long/${file}` });

    // It goes with the last case that has it: recorded anew, one may say something else
    for (const [name, left] of [
      ['one', [file]],
      ['two', []],
    ] as const) {
      writeFileSync(join(at, `${name}.jsonl`), '');
      dropUnnamed(at);
      expect(readdirSync(join(at, 'long'))).toEqual(left);
    }
  });
});

describe('a line that is kept', () => {
  const at = {
    stage: '/private/var/x/T/agents-1',
    model: 'http://127.0.0.1:5432',
    programs: { 'claude-code': '/Volumes/Work/me/.local/share/claude/versions/9.8.7', codex: '/opt/codex/codex' },
    person: { names: ['ada', 'Ada L.', 'Adas-Mac'], home: '/Volumes/Work/me', host: 'Adas-Mac.local' },
  };
  const NOW = Date.UTC(2026, 11, 30, 5, 49);
  /** What is kept of these, had they been said */
  const kept = (...said: unknown[]) =>
    cleaned(
      said.map((each) => ({ pid: 7, told: each as Record<string, unknown> })),
      at,
      NOW,
    ).map((line) => (JSON.parse(line) as { told: unknown }).told);

  it('has names for its places, however they are said', () => {
    expect(
      kept(
        { file: '/private/var/x/T/agents-1/project/a.txt', '/var/x/T/agents-1/home/.zshrc': 1 },
        'in -private-var-x-T-agents-1-project/9.jsonl and /var/x/T/agents-1/agents, from http://127.0.0.1:5432/v1',
        'by way of 127.0.0.1:5432, and not of 127.0.0.1:9',
        'Path: /Volumes/Work/me/.local/share/claude/versions/9.8.7',
      ),
    ).toEqual([
      { file: '<project>/a.txt', '<home>/.zshrc': 1 },
      'in <project>/9.jsonl and <stage>/agents, from <model>/v1',
      'by way of <model>, and not of 127.0.0.1:9',
      'Path: <claude-code>',
    ]);
  });

  it('has nothing of the computer and what is on it', () => {
    const program = { serverName: 'Adas-Mac.local', userAgent: 'apack/9.8.7 (Mac OS 26.3.1; arm64) unknown' };
    expect(kept({ ...program, pid: 4321 }, [{ processId: '84527' }, { processId: null }])).toEqual([
      { serverName: '<computer>', userAgent: 'apack/9.8.7 (Mac OS) unknown', pid: 1 },
      [{ processId: '1' }, { processId: null }],
    ]);
  });

  it('has the same number for the same id, a day for every time of this one, and no time for what took some', () => {
    const [one, two] = ['0199c1b2-0000-7abc-8def-0123456789ab', '11111111-2222-4333-8444-555555555555'];
    expect(kept({ id: two, of: [one, `${two}.jsonl`] })).toEqual([
      {
        id: '00000000-0000-4000-8000-000000000001',
        of: ['00000000-0000-7000-8000-000000000002', '00000000-0000-4000-8000-000000000001.jsonl'],
      },
    ]);
    const [file, commit] = [`sha256:${'0a'.repeat(32)}`, 'f1'.repeat(20)];
    expect(kept({ id: one, version: file }, [commit, `${file}: read`])).toEqual([
      { id: '00000000-0000-7000-8000-000000000001', version: `sha256:${'1'.padStart(64, '0')}` },
      ['2'.padStart(40, '0'), `sha256:${'1'.padStart(64, '0')}: read`],
    ]);
    expect(
      kept(
        { at: NOW, seconds: Math.round(NOW / 1000), window: 200_000, duration_ms: 1234, durationMs: 5, durationSeconds: 0.5 },
        '2026-12-30T05:49:37.123Z 2026/12/29/rollout-2026-12-30T05-49-37-x 2025-06-18 \u001b[2m2026-12-30T05:49:37Z',
      ),
    ).toEqual([
      { at: 1_767_225_600_000, seconds: 1_767_225_600, window: 200_000, duration_ms: 0, durationMs: 0, durationSeconds: 0 },
      '2026-01-01T00:00:00.000Z 2026/01/01/rollout-2026-01-01T00-00-00-x 2025-06-18 \u001b[2m2026-01-01T00:00:00Z',
    ]);
  });

  it('has a number for each name that is made up, and none for a word like it', () => {
    expect(
      kept(
        { agent_id: 'ab6796d83505b898c', run_id: '0myar1uxn-799cf7c5', to: 'ab6796d83505b898c.output' },
        '/x/.claude/worktrees/linear-humming-lemon on worktree-linear-humming-lemon',
        'in plans/plan-a-house-then-wise-dragonfly.md, plans/hidden-honey.md and docs/one-two-three.md',
        'in plans/temporal-humming-lemon.md',
        { tasks: [{ task_id: 'bmwiwhkyw' }], says: 'bmwiwhkyw runs in the workspace' },
      ),
    ).toEqual([
      { agent_id: 'made-up-1', run_id: 'made-up-2', to: 'made-up-1.output' },
      '/x/.claude/worktrees/made-up-3 on worktree-made-up-3',
      'in plans/plan-a-house-then-made-up-4.md, plans/made-up-5.md and docs/one-two-three.md',
      'in plans/made-up-6.md',
      { tasks: [{ task_id: 'made-up-7' }], says: 'made-up-7 runs in the workspace' },
    ]);
  });

  it('has what is set in the order of its names, for Codex says that in another each time', () => {
    const [web, model] = ['0a', 'f1'].map((byte) => byte.repeat(20));
    const [{ config }] = kept({ config: { web, model: { name: 1, at: model }, tools: [{ two: 2, one: 1 }] } }) as [{ config: object }];
    const [first, second] = ['1', '2'].map((number) => number.padStart(40, '0'));
    expect(JSON.stringify(config)).toBe(`{"model":{"at":"${first}","name":1},"tools":[{"one":1,"two":2}],"web":"${second}"}`);
  });

  it('is cut where it is long, and says how long it was', () => {
    const [text] = kept('word '.repeat(1_000));
    expect(text).toHaveLength(519);
    expect(text).toMatch(/word … \(5000 characters\)$/);
  });

  it.each([
    ['their name', 'by Ada'],
    ['the name of their computer', 'on Adas-Mac'],
    ['their home folder', '/Volumes/Work/me/notes'],
    ['their home folder as the name of another', '-Volumes-Work-me-notes'],
    ['where they keep temporary files', '/var/x/T/other'],
  ])('is refused where it has %s', (_, text) => {
    expect(() => kept('all is well', text)).toThrow(/says who ran this/);
    expect(() => kept('in Canada, at /usr/bin')).not.toThrow();
  });
});
