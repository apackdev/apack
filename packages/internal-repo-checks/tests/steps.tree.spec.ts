// What the table of `npm run chain` says, asked of this repository as it is: which steps an edit reaches, that the table
// names nothing that is gone, and that the jobs of the strict workflow leave no step out.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { isUnder, readsFile, withNeeds } from '../../../scripts/lib/runner.ts';
import { STEPS, stepsNamed, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

/** The steps that read `file` themselves, or that read what one of those builds */
const reachedBy = (file: string) =>
  STEPS.filter((step) => withNeeds([step], STEPS).some((each) => readsFile(each, file))).map(({ name }) => name);

it('runs for a document the two checks that read them, and nothing else', () => {
  for (const file of ['docs/references/cache-layers.md', 'CLAUDE.md', 'packages/default-setup/src/content/CLAUDE.md'])
    expect(reachedBy(file), file).toEqual(['check:links', 'check:words']);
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
      'test:unit:default-setup',
      'typecheck:default-setup',
      'test:e2e',
    ]),
  );
  for (const dir of ['apack-sdk', 'apack-host', 'apack-ui', 'apack-pack-build', 'main', 'renderer']) {
    expect(reached).not.toContain(`test:unit:${dir}`);
    expect(reached).not.toContain(`typecheck:${dir}`);
  }
  for (const own of ['typecheck:scripts', 'typecheck:tests', 'test:external-pack:contract']) expect(reached).not.toContain(own);
  // Of the CLI's specs, those over the shipped pack
  expect(reached.filter((name) => /^test:.*:apack-cli$/.test(name))).toEqual(['test:shipped:apack-cli']);
});

it('checks the shipped pack and its types without waiting for its build', () => {
  const needed = withNeeds(stepsNamed('typecheck:default-setup,check:default-setup'), STEPS).map(({ name }) => name);
  expect(needed).toContain('generate:default-setup');
  expect(needed).not.toContain('build:default-setup');
});

it('reads of a workspace what its importers read, and nothing of what the app starts from disk', () => {
  const main = STEPS.find(({ name }) => name === 'typecheck:main')!;
  expect(readsFile(main, 'packages/apack-host/src/bus/index.ts')).toBe(true);
  expect(readsFile(main, 'packages/apack-cli/src/index.ts')).toBe(false);
});

it('reads of a package the folder its entries are in, and nothing else that is built of it', () => {
  const pack = STEPS.find(({ name }) => name === 'typecheck:default-setup')!;
  expect(readsFile(pack, 'packages/apack-testing/dist/package/dist/harness.d.ts')).toBe(true);
  expect(readsFile(pack, 'packages/apack-testing/dist/package/package.json')).toBe(false);
});

it('has a step for the types and for the specs of every workspace that has them', () => {
  for (const [dir, { scripts }] of WORKSPACES) {
    if (scripts?.typecheck) expect(stepsNamed(`typecheck:${dir}`)).toHaveLength(1);
    if (fs.existsSync(path.join(REPO_ROOT, 'packages', dir, 'vitest.config.ts'))) expect(stepsNamed(`test:unit:${dir}`)).toHaveLength(1);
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

it('refuses a name no step has', () => {
  expect(() => stepsNamed('typecheck:*,test:unit:gone')).toThrow('No step is called test:unit:gone');
});

it('is run whole by the jobs of the strict workflow', () => {
  const workflow = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/strict-chain.yml'), 'utf8');
  const jobs = [...workflow.matchAll(/(?:--only|steps:) '([^']+)'/g)].map(([, steps]) => stepsNamed(steps!));
  expect(jobs.length).toBeGreaterThan(1);
  expect(STEPS.filter((step) => !jobs.some((job) => job.includes(step))).map(({ name }) => name)).toEqual([]);
});
