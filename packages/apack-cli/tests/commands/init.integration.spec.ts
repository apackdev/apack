// `apack pack init`: the pack it scaffolds, and the test setup it gives a pack that has none. That what it scaffolds
// builds, typechecks and passes its own tests is `scaffold.integration.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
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

it('scaffolds a pack with its generated modules, before anything is installed', async () => {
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
      'src/content/actions',
      'src/content/flows',
      'src/content/examples/hello.md',
      'src/__generated__/pack-entry-fe.ts',
      'tests/test-pack.spec.ts',
      ...TEST_SETUP,
    ]),
  ).toEqual([]);
  expect(JSON.parse(read(pack, 'apack.json'))).toMatchObject({
    id: 'test-pack',
    name: 'Test Pack',
    version: '0.1.0',
    features: {},
    content: { sources: { actions: 'src/content/actions', flows: 'src/content/flows' } },
  });
  expect(output).toContain('Created pack "test-pack" at ./test-pack/');

  const again = await callCli(parent, 'init', ['test-pack']);
  expect(again.code).toBe(1);
  expect(again.output).toContain('Directory "test-pack" already exists');
});

it('gives a pack the part of the test setup it lacks, once', async () => {
  const pack = packFixture({
    at: path.join(parent, 'untested'),
    files: {
      'playwright.config.ts': '// the pack has its own\n',
      'package.json': JSON.stringify({ name: 'untested', dependencies: { '@apackdev/testing': '^9.9.9' }, devDependencies: { own: '1' } }),
    },
  });
  const manifest = read(pack, 'apack.json');

  // From a folder inside it, as any command that works on a pack
  const output = await init(path.join(pack, 'src'));
  expect(missing(pack, TEST_SETUP)).toEqual([]);
  expect(read(pack, 'playwright.config.ts')).toBe('// the pack has its own\n');
  expect(output).not.toContain('Wrote playwright.config.ts');
  const { dependencies, devDependencies } = JSON.parse(read(pack, 'package.json'));
  expect(dependencies).toEqual({ '@apackdev/testing': '^9.9.9' });
  expect(Object.keys(devDependencies)).toEqual(['own', '@playwright/test', 'playwright-core', 'vitest']);
  expect(output).toContain('Added @playwright/test, playwright-core, vitest to devDependencies. Run: npm install');
  expect(read(pack, 'apack.json')).toBe(manifest);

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
