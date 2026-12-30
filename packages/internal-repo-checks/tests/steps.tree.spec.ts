// What the table of `npm run chain` says, asked of this repository as it is: which steps an edit reaches, that the table
// names nothing that is gone, and that the jobs of the strict workflow leave no step out.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { stagingDirName } from '@apackdev/host/replace-dir';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { isUnder, readsFile, withNeeds } from '../../../scripts/lib/runner.ts';
import { STEPS, stepsNamed, SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

/** The steps that read `file` themselves, or that read what one of those builds */
const reachedBy = (file: string) =>
  STEPS.filter((step) => withNeeds([step], STEPS).some((each) => readsFile(each, file))).map(({ name }) => name);

it('runs for a document the two checks that read them, and nothing else', () => {
  for (const file of ['docs/references/cache-layers.md', 'CLAUDE.md', 'packages/default-setup/src/content/CLAUDE.md'])
    expect(reachedBy(file), file).toEqual(['check:links', 'check:words']);
});

it('runs for a guide that is packed with a package also the suite that packs it', () => {
  expect(reachedBy('packages/pack-format/README.md')).toEqual(
    expect.arrayContaining(['check:links', 'check:words', 'test:integration:internal-repo-checks']),
  );
  expect(reachedBy('packages/pack-format/CLAUDE.md')).toEqual(['check:links', 'check:words']);
});

it('asks what holds for every file again after a change to any that is no document', () => {
  const files = repoFiles().filter((file) => !/^docs\/|\.md$/.test(file));
  // From each part of the repository one, so that a list that came out short is noticed
  expect(files).toEqual(
    expect.arrayContaining(['package.json', 'scripts/chain.ts', 'packages/default-setup/pack.ts', 'tests/e2e/ui/chat.spec.ts']),
  );
  for (const step of stepsNamed('check:tree,lint:check,format:check')) {
    const unread = files.filter((file) => !readsFile(step, file));
    expect(unread, step.name).toEqual([]);
  }
});

it('runs what a feature is compiled into, and nothing of a package below it', () => {
  const reached = reachedBy('packages/default-setup/src/features/pages/page.vue');
  expect(reached).toEqual(
    expect.arrayContaining([
      'build:default-setup',
      'check:default-setup',
      'test:unit:default-setup:frontend',
      'typecheck:default-setup',
      'test:e2e',
    ]),
  );
  for (const dir of ['sdk', 'host', 'ui', 'tools', 'main', 'renderer']) {
    expect(reached).not.toContain(`test:unit:${dir}`);
    expect(reached).not.toContain(`typecheck:${dir}`);
  }
  for (const own of ['typecheck:scripts', 'typecheck:tests', 'test:external-pack:contract']) expect(reached).not.toContain(own);
  // Of the CLI's specs, those over the shipped pack
  expect(reached.filter((name) => /^test:.*:tools$/.test(name))).toEqual(['test:shipped:tools']);
});

it('checks the shipped pack, its types and its specs without waiting for its build', () => {
  const needed = withNeeds(stepsNamed('typecheck:default-setup,check:default-setup,test:unit:default-setup:*'), STEPS).map(
    ({ name }) => name,
  );
  expect(needed).toContain('generate:default-setup');
  expect(needed).not.toContain('build:default-setup');
});

/** The suites that read a file themselves */
const suitesOver = (file: string) =>
  SUITES.filter(({ step, half }) => half !== 'tree' && readsFile(step, file)).map(({ step }) => step.name);

it('runs for a component of the pack only its specs that render', () => {
  const ofPack = (file: string) => suitesOver(file).filter((name) => name.startsWith('test:unit:'));
  expect(ofPack('packages/default-setup/src/features/pages/page.vue')).toEqual(['test:unit:default-setup:frontend']);
  expect(ofPack('packages/default-setup/src/features/pages/feature.ts')).toEqual([
    'test:unit:default-setup:backend',
    'test:unit:default-setup:frontend',
  ]);
});

it('runs for a spec the suite that it is in, and none of the others beside it', () => {
  expect(suitesOver('packages/tools/tests/build/pack-rules.spec.ts')).toEqual(['test:unit:tools']);
  expect(suitesOver('packages/tools/tests/build/pack-build.integration.spec.ts')).toEqual(['test:integration:tools']);
  expect(suitesOver('packages/default-setup/tests/features/sourceControl/be/why-not.spec.ts')).toEqual(['test:unit:default-setup:backend']);
  expect(suitesOver('packages/default-setup/tests/extensions/app/setup.frontend.spec.ts')).toEqual(['test:unit:default-setup:frontend']);
});

it("runs the end-to-end tests for the agents that a chat is tested with, which are among the pack's specs", () => {
  const e2e = STEPS.find(({ name }) => name === 'test:e2e')!;
  for (const name of ['fake-agents/claude.mjs', 'agent-programs.ts', 'programs.ts'])
    expect(readsFile(e2e, `packages/default-setup/tests/_support/${name}`), name).toBe(true);
});

it('reads of a workspace what its importers read, and nothing of what the app starts from disk', () => {
  const main = STEPS.find(({ name }) => name === 'typecheck:main')!;
  expect(readsFile(main, 'packages/host/src/bus/index.ts')).toBe(true);
  expect(readsFile(main, 'packages/tools/src/index.ts')).toBe(false);
});

it('reads for the pack the packages it names as they are published, and nothing of what those are made of', () => {
  for (const step of stepsNamed('typecheck:default-setup,test:unit:default-setup:*')) {
    expect(readsFile(step, 'packages/tools/dist/package/dist/testing/harness.js'), step.name).toBe(true);
    for (const file of [
      'tools/src/testing/harness.ts',
      'tools/src/pack-build/index.ts',
      'host/src/bus/index.ts',
      'tools/dist/package/dist/index.js',
    ])
      expect(readsFile(step, `packages/${file}`), `${step.name}: ${file}`).toBe(false);
  }
});

it('has a step for the types and for the specs of every workspace that has them', () => {
  for (const [dir, { scripts }] of WORKSPACES) {
    if (scripts?.typecheck) expect(stepsNamed(`typecheck:${dir}`)).toHaveLength(1);
    if (fs.existsSync(path.join(REPO_ROOT, 'packages', dir, 'vitest.config.ts'))) expect(stepsNamed(`test:unit:${dir}*`)).not.toEqual([]);
  }
});

it('names no file that is gone', () => {
  const files = repoFiles();
  const outputs = STEPS.flatMap((step) => step.outputs ?? []);
  const isThere = (input: string) =>
    outputs.some((output) => isUnder(input, output) || isUnder(output, input)) || files.some((file) => isUnder(file, input));
  const gone = STEPS.flatMap((step) => step.inputs.filter((input) => !isThere(input)).map((input) => `${step.name}: ${input}`));
  expect(gone).toEqual([]);
});

it('is the same in every checkout, whatever git ignores there', async () => {
  onTestFinished(() => void vi.doUnmock('node:fs'));
  // Every folder holds a few files more, as those of a checkout that is worked in do
  vi.doMock('node:fs', async (original) => {
    const real = await original<typeof fs>();
    const readdirSync = (dir: string, options?: object) => [
      ...real.readdirSync(dir, options),
      ...(options ? [] : ['.env', '.temp', 'notes.txt']),
    ];
    return { ...real, readdirSync };
  });
  vi.resetModules();
  const there = await import('../../../scripts/lib/steps.ts');
  const inputsOf = (steps: typeof STEPS) => Object.fromEntries(steps.map(({ name, inputs }) => [name, inputs]));
  expect(there.STEPS).not.toBe(STEPS);
  expect(inputsOf(there.STEPS)).toEqual(inputsOf(STEPS));
});

it('sees nothing of the output that a build takes the place of, which is deleted while other steps are at work', async () => {
  const outputs = STEPS.flatMap((step) => step.outputs ?? []).filter((output) => path.basename(output) === 'dist');
  expect(outputs.length).toBeGreaterThan(3);
  const moved = outputs.flatMap((output) =>
    (['previous', 'retired'] as const).map((kind) => `${path.dirname(output)}/${stagingDirName('dist', kind)}/index.js`),
  );
  const { stdout } = await execFileWhileWorking('git', ['check-ignore', ...moved], { cwd: REPO_ROOT });
  expect(stdout.trim().split('\n')).toEqual(moved);
});

it('refuses a name no step has', () => {
  expect(() => stepsNamed('typecheck:*,test:unit:gone')).toThrow('No step is called test:unit:gone');
});

it('is run whole by the jobs of the strict workflow', () => {
  const workflow = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/strict-chain.yml'), 'utf8');
  const jobs = [...workflow.matchAll(/(?:--only|steps:) '([^']+)'/g)].map(([, steps]) => stepsNamed(steps!));
  expect(jobs.length).toBeGreaterThan(1);
  expect(STEPS.filter((step) => !jobs.some((job) => job.includes(step))).map(({ name }) => name)).toEqual([]);
});
