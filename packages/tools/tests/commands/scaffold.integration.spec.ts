// What an author starts from works as it is written: a scaffolded pack with one of everything `apack pack add` can add
// validates, builds, typechecks, passes the unit tests it came with, runs in the app, and makes an archive that installs. The
// pack is in a folder of its own, and borrows only the checkout's installed packages, those that its `package.json` names.
// What each `add` writes is `add-feature.spec.ts`, `add-extensions.integration.spec.ts` and `add-command.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { _appDirOf } from '@apackdev/sdk/utils';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { createPackRegistry, extractPackArchive, installPackFromLocal, PACK_LAYOUT, verifyPack } from '@apackdev/host/packs';
import { loadAppPacks } from '@apackdev/host/packs/runtime';
import { validatePack } from '../../src/commands/validate.ts';
import { COMMANDS, type Command } from '../../src/command-tree.ts';
import { callCli, CLI, typecheckPack } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

await packagesBuiltOrRefuse();

/** Each run of `apack pack add` below, which between them name every entity it takes */
const ADDED = [
  ['feature', 'notes', '--description', 'Manage notes.', '--label', 'Notes', '--designation', 'notebook'],
  ['feature', 'git', '--description', 'Git repository operations.', '--system-only'],
  ['step', 'ping'],
  ['artifact', 'chart'],
  ['block', 'rating'],
  ['block', 'color-picker', '--input'],
  ['action', 'analyze-text'],
  ['prompt', 'summarize-text'],
  ['flow', 'onboarding'],
  ['command', 'recap'],
  ['document', 'handbook'],
  ['service', 'cache'],
  ['migration', '0.2.0'],
];

let parent: string;
let pack: string;
/** What `init` printed: it names commands, so it is held to the same rule as the files it wrote */
let printed: string;

const read = (file: string) => fs.readFileSync(path.join(pack, file), 'utf8');

/** As pnpm installs a pack: npm would put what these packages depend on beside them, where a file finds what nothing names */
function install(): void {
  const { dependencies, devDependencies } = JSON.parse(read('package.json')) as Record<string, Record<string, string>>;
  for (const name of Object.keys({ ...dependencies, ...devDependencies })) {
    const at = path.join(pack, 'node_modules', name);
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules', name), at, 'dir');
  }
}

beforeAll(async () => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-scaffold-')));
  const { code, output } = await callCli(parent, 'init', ['demo-pack']);
  expect(code, output).toBe(0);
  printed = output;
  pack = path.join(parent, 'demo-pack');
  install();
  for (const args of ADDED) {
    const added = await callCli(pack, 'add', args);
    expect(added.code, added.output).toBe(0);
  }
  // The command itself, which loads the pack's modules over the installed packages, as this process can't
  const built = await runCommand(process.execPath, [CLI, 'pack', 'build'], pack);
  expect(built.code, built.output).toBe(0);
});

afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

it('adds one of everything there is to add', async () => {
  const { output } = await callCli(pack, 'add', []);
  const entities = [...output.matchAll(/^ {2}(\w+) +(?:<\w+>)? /gm)].map(([, entity]) => entity);
  expect(entities.length).toBeGreaterThan(5);
  expect([...new Set(ADDED.map(([entity]) => entity))].sort()).toEqual(entities.sort());
});

it('is valid, and builds what it was given', async () => {
  expect(await validatePack(pack)).toMatchObject({ status: 'valid', diagnostics: [], build: { status: 'current' } });

  const content = (key: string) => JSON.parse(read(`dist/${PACK_LAYOUT.contentDir}/${key}.content.json`));
  expect(content('examples').records).toEqual([
    expect.objectContaining({ entity: 'DemoPackItem', title: 'Hello', body: expect.stringContaining('hello.md') }),
  ]);
  expect(JSON.parse(read(`dist/${PACK_LAYOUT.manifest}`)).features).toEqual({
    demoPack: expect.objectContaining({ surface: expect.objectContaining({ label: 'Demo Pack' }) }),
    notes: expect.objectContaining({ designation: 'notebook', surface: expect.objectContaining({ label: 'Notes' }) }),
    git: expect.not.objectContaining({ surface: expect.anything() }),
  });
});

it('typechecks, and is told of a wrong name in a page, where it is written', async () => {
  const { code, output } = await typecheckPack(pack);
  expect(code, output).toBe(0);

  const page = 'src/features/notes/page.vue';
  const written = read(page);
  fs.writeFileSync(
    path.join(pack, page),
    written.replace('run.add({ title }', 'run.add({ titel: title }').replace('item.title', 'item.name'),
  );
  try {
    const wrong = await typecheckPack(pack);
    expect(wrong.code).not.toBe(0);
    const lines = written.split('\n');
    const lineOf = (text: string) => lines.findIndex((line) => line.includes(text)) + 1;
    expect(wrong.output).toMatch(new RegExp(`notes/page\\.vue\\(${lineOf('run.add({')},\\d+\\).*'titel'`));
    expect(wrong.output).toMatch(new RegExp(`notes/page\\.vue\\(${lineOf('{{ item.title }}')},\\d+\\).*'name'`));
  } finally {
    fs.writeFileSync(path.join(pack, page), written);
  }
});

it('passes the unit tests it came with, and leaves the app suite to Playwright', async () => {
  // Verbose, because which files ran is the question and the default reporter names none of them off a terminal
  const vitest = path.join(REPO_ROOT, 'node_modules', '.bin', 'vitest');
  const { code, output } = await runCommand(vitest, ['run', '--reporter=verbose'], pack);
  expect(code, output).toBe(0);
  for (const file of ['content', 'features/demoPack', 'features/notes', 'features/git']) expect(output).toContain(`tests/${file}.spec.ts`);
  expect(output).not.toContain('tests/e2e');
});

it('installs, and the app takes what it defines', async () => {
  const userDataDir = path.join(parent, 'user-data');
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', userDataDir);
  // The loader checks a pack's hostVersion against the app's version
  startTestRuntime({ appVersion: '1.0.0' });
  await installPackFromLocal(pack, path.join(_appDirOf(userDataDir), 'packs'));
  const registry = createPackRegistry();
  expect(loadAppPacks(registry).loaded.map(({ manifest }) => manifest.name)).toEqual(['Demo Pack']);
  expect([...registry.surfaceIds()].sort()).toEqual(['demo-pack/demoPack', 'demo-pack/notes']);
  expect(registry.getPackRegistration('demo-pack')!.features?.git?.system).toBeDefined();
  expect([...registry.steps().keys(), ...registry.scripts().keys(), ...registry.flows().keys()]).toEqual([
    'demo-pack/ping',
    'demo-pack/analyze-text',
    'demo-pack/summarize-text',
    'demo-pack/onboarding',
  ]);
});

it('makes an archive an app verifies, and none of a build its sources moved on from', async () => {
  const out = path.join(parent, 'release');
  const exported = await callCli(pack, 'export', ['--out', out]);
  expect(exported.code, exported.output).toBe(0);
  const archive = path.join(out, 'demo-pack-0.1.0.tgz');
  const [sha256] = fs.readFileSync(`${archive}.sha256`, 'utf8').split(/\s+/);
  const extracted = await extractPackArchive(archive, path.join(parent, 'extracted'), sha256);
  expect(verifyPack(extracted).id).toBe('demo-pack');

  const document = path.join(pack, 'src/content/examples/hello.md');
  const written = fs.readFileSync(document, 'utf8');
  fs.writeFileSync(document, written.replace('Written from', 'Now written from'));
  try {
    const { code, output } = await callCli(pack, 'export', ['--out', path.join(parent, 'stale')]);
    expect(code).toBe(1);
    expect(output).toContain('is out of date: its sources or its installed packages changed since it was built. Run "apack pack build"');
    expect(fs.existsSync(path.join(parent, 'stale'))).toBe(false);
  } finally {
    fs.writeFileSync(document, written);
  }
});

it('says what is wrong with a pack no app would take, whichever command reads it', async () => {
  const definition = read('pack.ts');
  // A feature's id becomes a name in generated code, which this one can't be
  fs.writeFileSync(path.join(pack, 'pack.ts'), definition.replace('notes, git }', "notes, 'git-tools': git }"));
  try {
    for (const command of ['build', 'codegen'] as const) {
      const { code, output } = await callCli(pack, command);
      expect(code, command).toBe(1);
      expect(output, command).toMatch(/git-tools/);
    }
    const { status, diagnostics } = await validatePack(pack);
    expect(status).toBe('invalid');
    expect(diagnostics.map(({ message }) => message).join('\n')).toMatch(/git-tools/);
  } finally {
    fs.writeFileSync(path.join(pack, 'pack.ts'), definition);
  }
});

it('names only scripts and commands that exist, everywhere the scaffold names one', () => {
  const scripts = Object.keys(JSON.parse(read('package.json')).scripts);
  /** npm subcommands that are npm's own and run no script */
  const NOT_A_SCRIPT = ['ci', 'install', 'i'];
  /** The first words that mean "this line runs something", which so has to resolve to something that exists */
  const RUNNERS = ['npm', 'npx', 'yarn', 'pnpm', 'bunx', 'apack'];

  /** What a line names and cannot honour, or nothing when it can. Whatever a runner is given that isn't known is reported */
  const unknown = (line: string): string | undefined => {
    const tokens = line.split(/\s+/);
    const [first = '', second = '', third = ''] = tokens;
    if (!RUNNERS.includes(first)) return undefined;
    // `npm run x`, and npm's lifecycle shorthands, which run a script of that name
    if (first === 'npm') {
      const script = second === 'run' ? third : ['test', 'start'].includes(second) ? second : undefined;
      if (script !== undefined) return scripts.includes(script) ? undefined : `npm run ${script}`;
      return NOT_A_SCRIPT.includes(second) ? undefined : `npm ${second}`;
    }
    const command = first === 'apack' ? second : second === 'apack' ? third : undefined;
    if (command === undefined) return `${first} ${second}`;
    let node: Command | undefined = (COMMANDS as Record<string, Command>)[command];
    let index = first === 'apack' ? 2 : 3;
    while (node?.children && tokens[index] && !tokens[index]!.startsWith('-')) node = node.children[tokens[index++]!];
    return node ? undefined : tokens.slice(0, index).join(' ');
  };

  const offenders: string[] = [];
  const judge = (where: string, lines: readonly string[]) => {
    for (const line of lines) {
      const problem = unknown(line.trim());
      if (problem !== undefined) offenders.push(`${where}: ${problem}`);
    }
  };

  // Parsed rather than scanned: a step with a `name:` doesn't begin with `run:`
  const text = read('.github/workflows/ci.yml');
  const workflow = parseYaml(text) as { jobs?: Record<string, { steps?: { run?: string }[] }> };
  const steps = Object.values(workflow.jobs ?? {}).flatMap((job) => (job.steps ?? []).flatMap(({ run }) => run ?? []));
  expect(steps.length, 'parsed a different number of run steps than the workflow has').toBe((text.match(/^\s*-? ?run:/gm) ?? []).length);
  judge(
    'ci.yml',
    steps.flatMap((step) => step.split('\n')),
  );

  const named = [...read('README.md').matchAll(/`((?:npm|npx|apack)(?: [\w:-]+)+)/g)].map((match) => match[1]!);
  expect(named.length, 'the README names no commands, so this passed over nothing').toBeGreaterThan(0);
  judge('README.md', named);

  const commands = printed.split('\n').filter((line) => RUNNERS.includes(line.trim().split(/\s+/)[0]!));
  expect(commands.length, 'init printed no commands, so this passed over nothing').toBeGreaterThan(0);
  judge('init output', commands);

  expect(offenders, 'these name a script or command the scaffold does not provide').toEqual([]);
});
