// `apack pack validate`: which checks it makes of a pack, which it can't make, and what it says of the result. What each
// check finds is its own spec's: `@apackdev/tools/pack-build`'s, and `pack-rules.spec.ts` here.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_LAYOUT } from '@apackdev/pack-format';
import { CONTENT_INDEX_FILE, type ContentIndex } from '@apackdev/sdk/framework';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { validate, validatePack } from '../../src/commands/validate.ts';
import { tsconfig, write } from '../_support/pack-builds.ts';
import { sealDist } from '../_support/sealed-pack.ts';

await packagesBuiltOrRefuse();

let root: string;
beforeEach(() => {
  root = fs.realpathSync(packFixture({ nodeModules: path.join(REPO_ROOT, 'node_modules'), files: { 'tsconfig.json': tsconfig } }));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

/** The pack, with `parts` beside its one feature */
const pack = (parts: string) => ({
  'pack.ts': `import { defineAction, definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';

export default definePack({ id: 'demo-pack', name: 'Demo', features: { memos }, ${parts} });
`,
});

/** The memos feature, with `parts` beside its surface, which is a page unless another is given */
const memos = (parts: string, imports = '', surface = "page: './page.vue'") => ({
  'src/features/memos/feature.ts': `import { defineFeature, entity, text } from '@apackdev/sdk/define';
${imports}
export const memos = defineFeature({
  description: 'Fixture memos',
  surface: { label: 'Memos', icon: 'NotebookPen', ${surface} },
  ${parts}
});
`,
});

const MEMOS_SYSTEM = "import { memosSystem } from './be/system.ts';";
const machine = (states: string) => ({
  'src/features/memos/be/system.ts': `import { state } from '@apackdev/state';
export const memosSystem = state<{ states: { idle: {}; busy: {} } }, { type: 'START' }>()({ initial: 'idle', states: { ${states} } });
`,
});
const RUNNABLE_MACHINE = machine("idle: { on: { START: () => ({ at: 'busy' }) } }, busy: {}");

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

it('says what a pack is and that it is valid, builds nothing, and leaves the doors it wrote', async () => {
  write(root, { ...memos('system: memosSystem,', MEMOS_SYSTEM), ...RUNNABLE_MACHINE });
  const output = await run();
  expect(output).toContain(`Demo (demo-pack) 1.0.0, at ${root}\n`);
  expect(output).toContain('  feature memos: Fixture memos\n');
  expect(output).toContain('Build: none. Run "apack pack build".');
  expect(output).toContain('+ Pack is valid');
  expect(output).not.toContain('Not checked');
  expect(process.exitCode).toBeUndefined();
  expect(fs.existsSync(path.join(root, 'dist'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'src/__generated__/ears.ts'))).toBe(true);
});

it('lists what each feature has, each script and flow, and each compiled item of a current build, when asked', async () => {
  write(root, {
    ...pack(`
  hostVersion: '^1.0.0',
  scripts: [defineAction({ id: 'sweep', label: 'Sweep', description: 'Once a day', category: 'Home', run: () => null })],
  flows: [{ id: 'nightly', label: 'Nightly', triggers: [] }],
  content: { memos: { path: './content', format: { format: 'json', entity: 'Memo', identity: ['title'] } } },`),
    ...memos(
      'entities: { Memo }, system: memosSystem, views: { all: () => [], byTitle: ({ title }: { title: string }) => title },',
      `${MEMOS_SYSTEM}\nexport const Memo = entity({ title: text() });`,
    ),
    ...RUNNABLE_MACHINE,
    'content/sweep.json': '{ "title": "Sweep" }',
  });
  const manifest = (await validatePack(root)).manifest!;
  const entries = [{ key: 'memos', count: 2, items: [{ key: 'Sweep', description: 'Sweeps the floor' }, { key: 'Mop' }] }];
  const index = JSON.stringify({ version: 1, packId: manifest.id, entries } satisfies ContentIndex);
  sealDist(root, { manifest, built: { [`${PACK_LAYOUT.contentDir}/${CONTENT_INDEX_FILE}`]: index } });
  const brief = await run();
  expect(brief).toContain('Demo (demo-pack) 1.0.0 for apack ^1.0.0, at');
  expect(brief).toContain('  scripts: sweep\n  flows: nightly\n  content: memos\n');
  expect(brief).not.toMatch(/Sweep|Nightly|byTitle/);

  const listed = await run('--contents');
  expect(listed).toContain(`
  feature memos: Fixture memos
    views: all, byTitle
    entities: Memo
  scripts: sweep
  flows: nightly
  content: memos

scripts: 1
  sweep: Sweep. Once a day

flows: 1
  nightly: Nightly

content memos: 2
  Sweep: Sweeps the floor
  Mop
`);
  // The events of a system are types, which are gone when the pack runs, so none are named and none are denied
  expect(listed).not.toMatch(/START|takes|sends/);

  const report = JSON.parse(await run('--json'));
  expect(report).toMatchObject({
    manifest: { features: { memos: { views: ['all', 'byTitle'] } } },
    build: { content: { packId: 'demo-pack' } },
  });
  await expect(run('--json', '--contents')).rejects.toThrow('--json has the contents already');
});

it('names each thing that has to change, and goes on to the rules', async () => {
  write(root, {
    ...memos("settingsForm: './gone.vue', settings: {},"),
    'src/features/memos/be/log.ts': "console.log('sample');\n",
  });
  fs.rmSync(path.join(root, 'src/features/memos/page.vue'));
  const { status, diagnostics, skippedChecks } = await validatePack(root);
  expect(status).toBe('invalid');
  expect(diagnostics.map(({ code }) => code)).toEqual(['definition', 'definition', 'rule.backend-console']);
  expect(diagnostics.map(({ message }) => message).join('\n')).toMatch(/memos\/(page|gone)\.vue[^]*memos\/(page|gone)\.vue/);
  expect(skippedChecks.map(({ check }) => check)).toEqual(['state-graph']);

  const output = await run();
  expect(output).toMatch(/^The pack at .*\n\nErrors:\n[^]*Not checked:\n {2}- state-graph: Requires a pack that can be read\./);
  expect(output).toContain('Validation invalid.');
  expect(output).not.toContain('Pack is valid');
});

it('gives the same report as one line of JSON, and says in its exit code when a pack is not valid', async () => {
  write(root, { 'pack.ts': 'export default definePack({' });
  const report = JSON.parse(await run('--json'));
  expect(report).toEqual(JSON.parse(JSON.stringify(await validatePack(root))));
  expect(report).toMatchObject({
    status: 'invalid',
    diagnostics: [{ code: 'definition', message: expect.stringContaining('pack.ts') }],
    skippedChecks: [{ check: 'state-graph' }, { check: 'source-rules' }],
  });
  expect(process.exitCode).toBe(1);
});

it('calls a pack it could not check whole neither valid nor invalid, which has an exit code of its own', async () => {
  write(root, { ...memos('system: memosSystem,', MEMOS_SYSTEM), ...RUNNABLE_MACHINE });
  // Without it the types a state machine is checked with aren't known
  fs.rmSync(path.join(root, 'tsconfig.json'));
  expect(await run()).toContain('Validation incomplete.');
  expect(process.exitCode).toBe(2);
});

it('holds the source and the tests to the pack rules, less those the pack allows', async () => {
  write(root, {
    'src/extensions/log.ts': "console.log('sample');\n",
    'tests/log.spec.ts': "import { createEarsEngine } from '@elmdb/ears';\n",
  });
  const codes = async () => (await validatePack(root)).diagnostics.map(({ code }) => code);
  expect(await codes()).toEqual(['rule.backend-console', 'rule.elmdb-imports']);
  write(root, pack("checks: { allow: ['backend-console'] }"));
  expect(await codes()).toEqual(['rule.elmdb-imports']);
});

it('says what a machine of a feature cannot do, and which feature the pack leaves out', async () => {
  write(root, {
    ...memos('system: memosSystem,', MEMOS_SYSTEM),
    ...machine('idle: { on: { START: () => {} } }, busy: {}'),
    'src/features/boards/feature.ts': '',
  });
  const { diagnostics } = await validatePack(root);
  expect(diagnostics).toEqual([
    expect.objectContaining({ code: 'definition', severity: 'warning', message: expect.stringContaining("doesn't list boards") }),
    expect.objectContaining({ code: 'state-graph.defect', severity: 'error', path: ['features', 'memos', 'system'] }),
  ]);
});

it('says what an advisory is about and still calls the pack valid', async () => {
  write(root, {
    ...memos('', '', "state: './state.ts', canvas: './page.vue'"),
    'src/features/memos/child.ts': `import { state } from '@apackdev/state';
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
    'src/features/memos/state.ts': `import { state } from '@apackdev/state';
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
  const advised = await run();
  expect(advised).toContain('Warnings:');
  expect(advised).toContain('forward directly to child');
  expect(advised).toContain('+ Pack is valid');
});

it('says whether dist is a build of what is there now', async () => {
  const { manifest } = await validatePack(root);
  sealDist(root, { manifest, options: ['--dev'] });
  const { build } = await validatePack(root);
  expect(build).toEqual({ status: 'current', options: ['--dev'], revision: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(await run()).toMatch(/Build: current \(--dev\), revision [0-9a-f]{64}/);

  fs.appendFileSync(path.join(root, 'dist/runtime/index.cjs'), '// edited');
  expect((await validatePack(root)).build.status).toBe('stale');
  sealDist(root, { manifest });
  fs.appendFileSync(path.join(root, 'src/features/memos/feature.ts'), '// edited\n');
  const output = await run();
  expect(output).toContain('Build: out of date (its sources or its installed packages changed since it was built). Run');
  // A build is no part of whether the pack is right
  expect(output).toContain('+ Pack is valid');
});
