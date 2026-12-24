// `apack pack validate`: which checks it makes of a pack, in what order one rules out another, and what it says of the
// result. What each check finds is its own spec's: `@apackdev/pack-build`'s validators, and `pack-rules.spec.ts` here.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { FIXTURE_DATA, FIXTURE_ENTITY } from '@apackdev/sdk/testing/pack-fixture';
import { validate, validatePack } from '../../src/commands/validate.ts';
import { tsconfig, write } from '../_support/pack-builds.ts';
import { sealDist } from '../_support/sealed-pack.ts';

const MANIFEST = { id: 'checked-pack', name: 'Checked pack', version: '1.0.0', lifecycle: { onInit: 'src/hooks#onInit' } };
// A check that ran the pack would throw
const HOOKS = "throw new Error('This module ran');\nexport function onInit() {}\n";

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-validate-')));
  write(root, { 'package.json': '{ "type": "module" }', 'src/hooks.ts': HOOKS });
  declare({});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

const declare = (manifest: object) => write(root, { 'apack.json': JSON.stringify({ ...MANIFEST, ...manifest }) });
const files = () => fs.readdirSync(root, { recursive: true }).toSorted();

/** Runs the command in the pack and answers what it printed */
async function run(...args: string[]): Promise<string> {
  vi.spyOn(process, 'cwd').mockReturnValue(path.join(root, 'src'));
  vi.mocked(console.log).mockClear();
  await validate(args);
  return vi
    .mocked(console.log)
    .mock.calls.map((line) => line.join(' '))
    .join('\n');
}

it('says what a pack declares and that it is valid, running and writing nothing', async () => {
  const before = files();
  const output = await run();
  expect(output).toContain(`Checked pack (checked-pack) 1.0.0, at ${root}\n`);
  expect(output).toContain('  lifecycle: onInit');
  expect(output).toContain('Generated files: none. "apack pack build --codegen" writes them');
  expect(output).toContain('Build: none. Run "apack pack build".');
  expect(output).toContain('+ Pack is valid');
  expect(process.exitCode).toBeUndefined();
  expect(files()).toEqual(before);
});

it('lists what a current build holds when asked: the events of each feature, and each compiled item with what it uses', async () => {
  declare({
    hostVersion: '^1.0.0',
    data: FIXTURE_DATA,
    features: {
      sync: {
        description: 'Keeps notes in step.',
        system: { entry: 'src/sync.ts', contract: 'src/contract.ts#Sync' },
        surface: { label: 'Sync', state: 'src/state.ts', canvas: 'src/canvas.vue' },
      },
    },
    content: {
      formats: { rows: { compiler: 'src/rows.ts', entity: FIXTURE_ENTITY } },
      sources: { plans: { path: 'content/plans', format: 'rows' }, steps: { path: 'content/steps', format: 'rows' } },
    },
  });
  sealDist(root, {
    events: { sync: { system: { incoming: ['START', 'STOP'], outgoing: [] }, surface: { receives: ['STARTED'] } } },
    content: [
      { key: 'steps', written: true, count: 1, items: [{ key: 'Sweep', description: 'Sweeps the floor' }] },
      {
        key: 'plans',
        written: true,
        count: 2,
        items: [{ key: 'Morning' }, { key: 'Night' }],
        references: [
          { item: 'Morning', path: 'steps[0]', kind: 'static', target: { key: 'steps', item: 'Sweep' } },
          { item: 'Morning', path: 'steps[1]', kind: 'static', target: { key: 'steps', item: 'Sweep' } },
          { item: 'Morning', path: 'steps[2]', kind: 'static', target: { key: 'steps', item: 'Mop' } },
          { item: 'Night', path: 'steps[0]', kind: 'dynamic', target: { key: 'steps' } },
        ],
      },
    ],
  });
  const brief = await run();
  expect(brief).toContain('Checked pack (checked-pack) 1.0.0 for apack ^1.0.0, at');
  expect(brief).toContain('  feature sync: Keeps notes in step.\n');
  expect(brief).not.toContain('Sweep');
  const listed = await run('--contents');
  expect(listed).toContain(`
feature sync
  its system takes START, STOP
  and sends nothing
  its surface takes STARTED

content steps: 1
  Sweep: Sweeps the floor

content plans: 2
  Morning
    uses steps: Sweep
    uses steps: Mop, which this pack does not hold
  Night
    uses steps: one it picks as it runs
`);
  const { build } = JSON.parse(await run('--json'));
  expect(build).toMatchObject({ events: { sync: { surface: { receives: ['STARTED'] } } }, content: { packId: 'checked-pack' } });
  await expect(run('--json', '--contents')).rejects.toThrow('--json has the contents already');
});

it('gives the same report as one line of JSON, and says in its exit code when a pack is not valid', async () => {
  declare({ version: '1.0.0garbage', checks: { allow: ['host-imports'] } });
  const report = JSON.parse(await run('--json'));
  expect(report).toEqual(JSON.parse(JSON.stringify(await validatePack(root))));
  expect(report.status).toBe('invalid');
  const named = new Set(report.diagnostics.map(({ path: at }: { path: string[] }) => at.join('.')));
  expect(named).toEqual(new Set(['version', 'checks.allow.0']));
  expect(process.exitCode).toBe(1);

  const text = await run();
  expect(text).toContain('Errors:');
  expect(text).toContain('Validation invalid.');
  expect(text).not.toContain('Pack is valid');
});

describe('a check that cannot be made', () => {
  const skipped = async () => (await validatePack(root)).skippedChecks.map(({ check }) => check);
  const FEATURE = {
    features: { notes: { description: 'Notes.', surface: { label: 'Notes', state: 'src/state.ts', canvas: 'src/canvas.vue' } } },
  };

  it('is every other one, when the manifest cannot be read', async () => {
    write(root, { 'apack.json': '{' });
    expect(await skipped()).toEqual(['declared-sources', 'codegen', 'state-graph', 'source-rules']);
    expect(await run()).toMatch(/^The pack at .*\n\nErrors:\n[^]*Not checked:\n {2}- declared-sources: Requires a valid manifest\./);
  });

  it('is code generation, when a declared file is not there', async () => {
    declare({ lifecycle: { onInit: 'src/gone#onInit' } });
    expect(await skipped()).toEqual(['codegen']);
    declare({ ...FEATURE, lifecycle: { onInit: 'src/gone#onInit' } });
    expect(await skipped()).toEqual(['codegen', 'state-graph']);
  });

  it('is what code generation did not get to, when it fails', async () => {
    declare({ lifecycle: { onInit: 'src/hooks#missing' } });
    const { status, diagnostics } = await validatePack(root);
    expect(status).toBe('invalid');
    expect(diagnostics).toEqual([expect.objectContaining({ code: 'codegen.failed', message: expect.stringMatching(/onInit.*missing/) })]);
    expect(await skipped()).toEqual(['remaining-codegen']);
  });

  it('leaves the pack neither valid nor invalid, which has an exit code of its own', async () => {
    // Without a tsconfig.json the types a state machine is checked with aren't known
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    write(root, {
      'src/state.ts': "import { state } from '@apackdev/state';\nexport default state()({});\n",
      'src/canvas.vue': '<template><div /></template>\n',
    });
    declare(FEATURE);
    expect(await run()).toContain('Validation incomplete.');
    expect(process.exitCode).toBe(2);

    write(root, { 'tsconfig.json': tsconfig });
    process.exitCode = undefined;
    expect(await run()).toContain('+ Pack is valid');
    expect(process.exitCode).toBeUndefined();
  });
});

it('holds the source and the tests to the pack rules whatever else it found, less those the pack allows', async () => {
  write(root, { 'src/extensions/log.ts': "console.log('sample');\n", 'tests/log.spec.ts': "import { EARS } from '@elmdb/ears';\n" });
  const codes = async () => (await validatePack(root)).diagnostics.map(({ code }) => code);
  expect(await codes()).toEqual(['rule.backend-console', 'rule.ears-imports']);
  declare({ checks: { allow: ['backend-console'] } });
  expect(await codes()).toEqual(['rule.ears-imports']);
  declare({ lifecycle: { onInit: 'src/hooks#missing' } });
  expect(await codes()).toEqual([expect.not.stringContaining('rule.'), 'rule.backend-console', 'rule.ears-imports']);
});

it('says what an advisory is about and still calls the pack valid', async () => {
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  write(root, {
    'tsconfig.json': tsconfig,
    'src/canvas.vue': '<template><div /></template>\n',
    'src/child.ts': `import { state } from '@apackdev/state';
export type ChildEvent = { type: 'A' } | { type: 'B' } | { type: 'C' };
export const childState = state<{ data: { n: number } }, ChildEvent>()({
  data: { n: 0 },
  on: {
    A: (_event, { data }) => ({ data: { n: data.n + 1 } }),
    B: (_event, { data }) => ({ data: { n: data.n + 2 } }),
    C: (_event, { data }) => ({ data: { n: data.n + 3 } }),
  },
});
`,
    'src/state.ts': `import { state } from '@apackdev/state';
import { childState, type ChildEvent } from './child.ts';
export default state<{ starts: { child: typeof childState } }, ChildEvent>()({
  starts: () => ({ child: childState }),
  on: {
    A: (event, { tell, child }) => { tell(child('child'), event); },
    B: (event, { tell, child }) => { tell(child('child'), event); },
    C: (event, { tell, child }) => { tell(child('child'), event); },
  },
});
`,
  });
  declare({
    features: { notes: { description: 'Notes.', surface: { label: 'Notes', state: 'src/state.ts', canvas: 'src/canvas.vue' } } },
  });
  const advised = await run();
  expect(advised).toContain('Warnings:');
  expect(advised).toContain('forward directly to child');
  expect(advised).toContain('+ Pack is valid');

  write(root, {
    'src/state.ts': `import { state } from '@apackdev/state';
export default state<{ states: { idle: {}; dead: {} } }, never>()({ initial: 'idle', states: { idle: {}, dead: {} } });
`,
  });
  const { status, diagnostics } = await validatePack(root);
  expect(status).toBe('invalid');
  expect(diagnostics).toEqual([expect.objectContaining({ code: 'state-graph.defect', severity: 'error' })]);
});

it('says whether dist is a build of what is there now', async () => {
  sealDist(root, { options: ['--dev'] });
  const { build } = await validatePack(root);
  expect(build).toEqual({ status: 'current', options: ['--dev'], events: {}, revision: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(await run()).toMatch(/Build: current \(--dev\), revision [0-9a-f]{64}/);

  fs.appendFileSync(path.join(root, 'dist/runtime/index.cjs'), '// edited');
  expect((await validatePack(root)).build.status).toBe('stale');
  sealDist(root);
  write(root, { 'src/hooks.ts': `${HOOKS}// edited\n` });
  const output = await run();
  expect(output).toContain('Build: out of date, since its sources or its installed packages changed since it was built.');
  // A build is no part of whether the pack is right
  expect(output).toContain('+ Pack is valid');
});
