// The CLI the packaged app carries and puts on PATH (`bin/app-launcher.sh`): one bundle, laid out unlike the source tree
// every other spec here runs, so what it finds beside itself (its templates, the packages it builds with) is only found out by
// running it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { verifyPack } from '@apackdev/host/packs';
import { runCommand } from '../_support/run-command.ts';

packagesBuiltOrRefuse('npm run packages:ensure');

const BUNDLED_CLI = path.join(REPO_ROOT, 'packages/apack-cli/dist/package/bin/apack.mjs');

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-bundled-cli-')));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** The checkout's packages without `@apackdev/cli`, which the command would hand over to where a pack has it */
function linkPackages(pack: string): void {
  const link = (scope: string, wanted: (name: string) => boolean) => {
    const from = path.join(REPO_ROOT, 'node_modules', scope);
    const to = path.join(pack, 'node_modules', scope);
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from).filter(wanted)) fs.symlinkSync(path.join(from, name), path.join(to, name), 'dir');
  };
  link('', (name) => !name.startsWith('.') && name !== '@apackdev');
  link('@apackdev', (name) => name !== 'cli');
}

it('scaffolds a pack and builds it', async () => {
  const run = (cwd: string, ...args: string[]) => runCommand(process.execPath, [BUNDLED_CLI, 'pack', ...args], cwd);
  const scaffolded = await run(root, 'init', 'demo-pack');
  expect(scaffolded.code, scaffolded.output).toBe(0);
  const pack = path.join(root, 'demo-pack');
  linkPackages(pack);
  const built = await run(pack, 'build');
  expect(built.code, built.output).toBe(0);
  expect(verifyPack(path.join(pack, 'dist')).id).toBe('demo-pack');
});
