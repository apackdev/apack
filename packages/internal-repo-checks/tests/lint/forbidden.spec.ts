// The lint rules that say what no code may hold (`scripts/lint/forbidden.ts`, `reason.ts`), run by oxlint, as `lint:check`
// runs them: each line of the first list is one finding, and none of the second is
import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';
import { apack } from '../../../../scripts/lint/index.ts';

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

const CASES: Record<string, { found: string[]; fine: string[] }> = {
  reserved: {
    found: [
      "import { Database } from 'elmdb';",
      "import type { Database } from 'elmdb/binding';",
      "const { Database } = await import('elmdb');",
      "import { _electron } from '@playwright/test';",
      "import { _electron as electron } from '@playwright/test';",
      'const app = await playwright._electron.launch({});',
      "await page.evaluate(() => (window as AppWindow).__e2eSystems.send('notes', {}));",
      'protocol.registerSchemesAsPrivileged([]);',
      "import { _installProjections } from '@apackdev/sdk/runtime';",
    ],
    fine: [
      "import { openDatabase } from '@elmdb/ears/database';",
      "import { test } from '@playwright/test';",
      'const read = (_electron: boolean) => 1;',
      "await app.send('notes', {});",
    ],
  },
  'terminal-view': {
    found: [
      "import { TerminalView } from '@apackdev/terminal-view';",
      "import type { Theme } from '@apackdev/terminal-view';",
      "const { TerminalView } = await import('@apackdev/terminal-view');",
    ],
    fine: ["import { terminalPool } from '../utils/terminal-pool.ts';", "import { brokerBinary } from '@apackdev/terminal';"],
  },
  'shared-packages': {
    found: [
      "const external = ['@apackdev/sdk'];",
      "build.onResolve({ filter }, () => external.includes('@apackdev/sdk/*'));",
      "const isShared = name === '@apackdev/state';",
    ],
    fine: [
      "import { untypedQuery } from '@apackdev/sdk';",
      "const runtime = require.resolve('@apackdev/sdk/runtime');",
      "const BRIDGE = { '@apackdev/sdk': sdk };",
      'const external = [...SHARED_INSTANCE_PACKAGES];',
    ],
  },
  'repo-files': {
    found: ["execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT });"],
    fine: ["repoFiles((file) => file.endsWith('.ts'));", "const asks = node.text === 'ls-files';"],
  },
  environment: {
    found: [
      'const env = process.env.APACK_ENV;',
      "path.join(home, 'Library', 'Application Support', name);",
      'const at = `${home}/Library/Application Support/${name}`;',
      "const packaged = process.env.NODE_ENV === 'production';",
      "if ('production' !== process.env.NODE_ENV) start();",
    ],
    fine: [
      'const { env } = resolveAppEnvironment();',
      "spawn(node, [], { env: { APACK_ENV: 'test' } });",
      "const beta = env === 'production';",
    ],
  },
  'input-watch': {
    found: ["fs.watch('.', () => rebuild());", "fs.watchFile('pack.ts', rebuild);", "import { watch } from 'node:fs';"],
    fine: ['inputs.watch(file);', "import { watch } from 'vite';", "import { readFileSync } from 'node:fs';"],
  },
  'injected-clock': {
    found: ['const at = Date.now();', 'setTimeout(flush, 500);', 'setInterval(poll, 500);'],
    fine: ['const at = now();', 'clock.after(500, flush);', 'clearTimeout(timer);', 'const at = new Date(row.createdAt);'],
  },
  clock: {
    found: [
      'await vi.waitFor(check, { timeout: 20_000 });',
      'await vi.waitFor(check, 20_000);',
      'await expect.poll(read, 5_000).toBe(1);',
      "spawnSync('git', [], { timeout: 1_000 });",
      "await run('ps', [], { timeout });",
      'run(url, { signal: AbortSignal.timeout(500) });',
      "await expect(page.locator('x')).toBeVisible({ timeout: 10_000 });",
      "it('slow', { timeout: 9_000 }, () => {});",
    ],
    fine: [
      "await execFileWhileWorking('ps', [], { timeout: 5_000 });",
      'await vi.waitFor(check);',
      'await vi.waitFor(check, { timeout: 0 });',
      'await vi.waitFor(check, 0);',
      "await expect.poll(read, 'the window is there').toBe(true);",
      'await expect.poll(read, `the window of ${pack} is there`).toBe(true);',
      'export default definePackE2EConfig({ timeout: 120_000, expect: { timeout: 30_000 } });',
      'expect(options).toEqual({ timeout: 5_000 });',
      'pending.set(id, { timeout: setTimeout(fail, 5_000) });',
      'pending.set(id, { reject, timeout });',
      'await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(500)]) });',
      "it('long', { meta: cpuBudget(60_000) }, () => {});",
    ],
  },
  reason: {
    found: ['// oxlint-disable-next-line apack/clock\nrun();', '/* eslint-disable apack/theme-colors, apack/clock */'],
    fine: [
      '// oxlint-disable-next-line apack/clock -- the network is slow, and nothing else can be read of it\nrun();',
      '// oxlint-disable-next-line no-empty\nrun();',
    ],
  },
  'test-waits': {
    found: [
      'beforeAll(async () => {}, 240_000);',
      "it('trailing', () => {}, 5_000);",
      "it.only('only', async () => {}, 5_000);",
      "it.each([1])('each', async () => {}, 60_000);",
      'await new Promise((resolve) => setTimeout(resolve, 50));',
      'await new Promise<void>((resolve) => setTimeout(() => resolve(), delay));',
      'await new Promise((resolve) => { setTimeout(resolve, 50); });',
      "import { setTimeout as sleep } from 'node:timers/promises';",
      "import { execFileSync } from 'node:child_process';",
      'const run = promisify(execFile);',
    ],
    fine: [
      'beforeAll(async () => {});',
      "it('options', { retry: 1 }, () => {});",
      "it('timer', () => { setTimeout(() => {}, 500); });",
      'await new Promise((resolve) => setTimeout(resolve, 0));',
      "await new Promise((resolve) => child.once('exit', resolve));",
      "await new Promise((resolve) => { setTimeout(read, 1_500); child.once('exit', resolve); });",
      "import { spawn } from 'node:child_process';",
    ],
  },
};

for (const [name, { found, fine }] of Object.entries(CASES)) {
  tester.run(name, apack.rules![name] as never, { valid: fine, invalid: found.map((code) => ({ code, errors: 1 })) });
}
