// `apack pack init`: the pack it scaffolds, and the test setup it gives a pack that has none. That what it scaffolds
// builds, typechecks and passes its own tests is `scaffold.integration.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { openDefinition } from '../../src/commands/add/definition.ts';
import { callCli } from '../_support/pack-builds.ts';

let parent: string;
beforeAll(() => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-init-')));
});
afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

const TEST_SETUP = ['vitest.config.ts', 'tests/setup.ts', 'playwright.config.ts', 'tests/e2e/smoke.spec.ts'];

const read = (root: string, file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const missing = (root: string, files: readonly string[]) => files.filter((file) => !fs.existsSync(path.join(root, file)));

async function init(cwd: string, ...args: string[]): Promise<string> {
  const { code, output } = await callCli(cwd, 'init', args);
  expect(code, output).toBe(0);
  return output;
}

it('scaffolds a pack with a feature to start from, before anything is installed', async () => {
  const output = await init(parent, 'test-pack');
  const pack = path.join(parent, 'test-pack');
  expect(
    missing(pack, [
      'package.json',
      'tsconfig.json',
      '.gitignore',
      'README.md',
      '.github/workflows/ci.yml',
      'src/env.d.ts',
      'src/content/examples/hello.md',
      'src/features/testPack/page.vue',
      'tests/content.spec.ts',
      'tests/features/testPack.spec.ts',
      ...TEST_SETUP,
    ]),
  ).toEqual([]);
  const said = (...at: string[]) => openDefinition(pack, 'pack.ts').read(at)?.getText();
  expect([said('id'), said('name'), said('features')]).toEqual(["'test-pack'", "'Test Pack'", '{ testPack }']);
  expect(JSON.parse(read(pack, 'package.json'))).toMatchObject({ name: '@apack-pack/test-pack', version: '0.1.0' });
  expect(output).toContain('Created pack "test-pack" at ./test-pack/');
  expect(output).toContain('npm install');

  const again = await callCli(parent, 'init', ['test-pack']);
  expect(again.code).toBe(1);
  expect(again.output).toContain('Directory "test-pack" already exists');
});

it('has nothing to install for a pack in a checkout, whose packages are there, and generates at once', async () => {
  const folder = path.join(parent, 'in-a-checkout');
  fs.mkdirSync(folder);
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(folder, 'node_modules'), 'dir');
  const output = await init(folder, 'test-pack');
  expect(missing(path.join(folder, 'test-pack'), ['src/__generated__/ears.ts', 'src/__generated__/fe.ts'])).toEqual([]);
  expect(output).not.toContain('npm install');
});

it('gives a pack the part of the test setup it lacks, once', async () => {
  const pack = packFixture({
    at: path.join(parent, 'untested'),
    files: {
      'playwright.config.ts': '// the pack has its own\n',
      'package.json': JSON.stringify({ name: 'untested', dependencies: { '@apackdev/tools': '^9.9.9' }, devDependencies: { own: '1' } }),
    },
  });
  const definition = read(pack, 'pack.ts');

  // From a folder inside it, as any command that works on a pack
  const output = await init(path.join(pack, 'src'));
  expect(missing(pack, TEST_SETUP)).toEqual([]);
  expect(read(pack, 'playwright.config.ts')).toBe('// the pack has its own\n');
  expect(output).not.toContain('Wrote playwright.config.ts');
  const { dependencies, devDependencies } = JSON.parse(read(pack, 'package.json'));
  expect(dependencies).toEqual({ '@apackdev/tools': '^9.9.9' });
  expect(Object.keys(devDependencies).sort()).toEqual(['@playwright/test', 'own', 'playwright-core', 'vitest']);
  expect(output).toMatch(/Added .*vitest.* to devDependencies\. Run: npm install/);
  expect(read(pack, 'pack.ts')).toBe(definition);

  const written = read(pack, 'package.json');
  expect(await init(pack)).toBe('This pack has its test setup. Give a name to write a new pack.\n');
  expect(read(pack, 'package.json')).toBe(written);
});

it('leaves a pack its own vitest config, and says what the setup needs of it', async () => {
  const pack = packFixture({ at: path.join(parent, 'configured'), files: { 'vite.config.mts': 'export default {};\n' } });
  const output = await init(pack);
  expect(missing(pack, TEST_SETUP)).toEqual(['vitest.config.ts']);
  expect(read(pack, 'vite.config.mts')).toBe('export default {};\n');
  expect(output).toMatch(/vite\.config\.mts is the pack's own: what definePackTestConfig .* sets has to be in it/);
});
