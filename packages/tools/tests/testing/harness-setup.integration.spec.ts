// Where the harness finds the pack, and which tests it runs: a pack's unit tests run from anywhere with --root,
// tests that run concurrently, or test files sharing the harness, fail naming why, and a pack without the setup gets it with
// the first feature `apack pack add` writes a test for.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { callCli } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const CLI = path.join(REPO_ROOT, 'packages', 'tools', 'bin', 'apack.mjs');
const VITEST = path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/** A nested vitest or CLI run, off this worker's event loop */
const run = (command: string, args: string[], cwd: string) => runCommand(command, args, cwd, { env: { CI: '', NO_COLOR: '1' } });

/** A pack whose unit tests are `spec`, set up as `apack pack init` sets one up */
function testedPack(spec: string, files: Record<string, string> = {}): string {
  const root = packFixture({
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    files: {
      'vitest.config.ts': `import { definePackTestConfig } from '@apackdev/tools/testing/vitest';
export default definePackTestConfig({ dataDirPrefix: 'harness-setup-' });
`,
      'tests/setup.ts': `import { setupPackTests } from '@apackdev/tools/testing/harness';
import pack from '../pack.ts';
await setupPackTests({ pack });
`,
      'tests/pack.spec.ts': spec,
      ...files,
    },
  });
  dirs.push(root);
  return root;
}

describe("a pack's unit tests on the harness", () => {
  it('find the pack from the vitest project root when run from another directory (--root)', async () => {
    const root = testedPack(`
import { expect, it } from 'vitest';
import { importContent } from '@apackdev/tools/testing/harness';
it('writes nothing', async () => {
  expect(await importContent()).toEqual({});
});`);
    // inherent: runs a pack's own vitest suite from another cwd — the nested runner is the thing under test
    const result = await run(process.execPath, [VITEST, 'run', '--root', root], tempDir('apack-elsewhere-'));
    expect(result.output).toMatch(/Tests\s+1 passed/);
  });

  it('fail naming why when test files share the harness (vitest isolate off)', async () => {
    const spec = `
import { expect, it } from 'vitest';
import { importContent } from '@apackdev/tools/testing/harness';
it('writes nothing', async () => {
  expect(await importContent()).toEqual({});
});`;
    const root = testedPack(spec, {
      'tests/other.spec.ts': spec,
      // `isolate: false` is the thing under test, and a pack sets what the helper does not by spreading it —
      // which is also the only way to override anything `definePackTestConfig` decides
      'vitest.config.ts': `
import { definePackTestConfig } from '@apackdev/tools/testing/vitest';
const base = await definePackTestConfig({ dataDirPrefix: 'harness-setup-' });
export default { ...base, test: { ...base.test, isolate: false, fileParallelism: false } };`,
    });
    // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
    const result = await run(process.execPath, [VITEST, 'run'], root);
    expect(result.output).toContain('setupPackTests() already ran in this process');
    expect(result.output).toContain('`isolate` on (the default)');
  });

  it("fail when a system reported an error the test didn't take", async () => {
    const root = testedPack(`
import { expect, it } from 'vitest';
import { takeSystemErrors } from '@apackdev/tools/testing/harness';
import { reportError } from '@apackdev/sdk/logger';
const lose = () => reportError({ error: new Error('lost memo'), source: 'memos' });
it('leaves it', lose);
it('takes it', () => {
  lose();
  expect(takeSystemErrors()).toEqual([expect.objectContaining({ type: 'SYSTEM_ERROR', source: 'memos', message: 'lost memo' })]);
});`);
    // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
    const { output } = await run(process.execPath, [VITEST, 'run'], root);
    expect(output).toMatch(/Tests\s+1 failed \| 1 passed/);
    expect(output).toContain("Systems reported errors the test didn't take (takeSystemErrors()):");
    expect(output).toContain('memos: lost memo');
  });

  it('fail concurrent tests, naming why', async () => {
    const root = testedPack(`
import { it } from 'vitest';
it.concurrent('one', async () => {});
it.concurrent('two', async () => {});`);
    // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
    const result = await run(process.execPath, [VITEST, 'run'], root);
    expect(result.output).toMatch(/Tests\s+2 failed/);
    expect(result.output).toContain('"one" runs concurrently: harness tests share one database, service mocks and apps per file');
  });

  it('run a concurrent test nothing runs alongside: alone in its group, or next to skipped ones', async () => {
    const root = testedPack(`
import { describe, it } from 'vitest';
it.concurrent('alone', async () => {});
it('after it', async () => {});
describe.concurrent('a concurrent suite', () => {
  it('runs', async () => {});
  it.skip('skipped', async () => {});
});`);
    // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
    const result = await run(process.execPath, [VITEST, 'run'], root);
    expect(result.output).toMatch(/Tests\s+3 passed \| 1 skipped/);
  });
});

describe('apack pack add feature in a pack without the unit test setup', () => {
  it('adds the harness setup its tests run on, and the tests pass', async () => {
    const tmp = tempDir('apack-untested-');
    // produces: the pack the test then takes the setup from
    expect((await callCli(tmp, 'init', ['untested'])).code).toBe(0);
    const pack = path.join(tmp, 'untested');
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(pack, 'node_modules'), 'dir');
    // No tests/setup.ts, a vitest config that is there, and no harness among its packages
    fs.rmSync(path.join(pack, 'tests'), { recursive: true });
    const pkgPath = path.join(pack, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    delete pkg.devDependencies['@apackdev/tools'];
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    // process: the report the command prints, line by line, is the assertion
    const added = await run(process.execPath, [CLI, 'pack', 'add', 'feature', 'memos', '--description', 'Manage memos.'], pack);

    expect(added.code, added.output).toBe(0);
    expect(added.output).toContain('Wrote tests/setup.ts');
    expect(added.output).toContain('+ tests/features/memos.spec.ts');
    expect(added.output).toContain("vitest.config.ts is the pack's own");
    expect(added.output).toContain('Added @apackdev/tools to devDependencies. Run: npm install');
    expect(JSON.parse(fs.readFileSync(pkgPath, 'utf-8')).devDependencies['@apackdev/tools']).toMatch(/^\^/);
    // The kept config is the scaffold's, which loads tests/setup.ts
    // inherent: runs a pack's own vitest suite — the nested runner is the thing under test
    // Verbose, because which file ran is the question and the default reporter names none of them off a terminal
    const unit = await run(process.execPath, [VITEST, 'run', '--reporter=verbose'], pack);
    expect(unit.output).toMatch(/tests\/features\/memos\.spec\.ts/);
    expect(unit.output).toMatch(/Tests\s+2 passed/);
  });
});
