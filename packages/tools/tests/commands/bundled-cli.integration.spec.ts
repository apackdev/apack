// The CLI the packaged app carries and puts on PATH (`bin/app-launcher.sh`): one bundle, laid out unlike the source tree
// every other spec here runs, so what it finds beside itself (its templates, the packages it builds with, the command itself)
// is only found out by running it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { verifyPack } from '@apackdev/host/packs';
import { write } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

await packagesBuiltOrRefuse();

const BUNDLED_CLI = path.join(REPO_ROOT, 'packages/tools/dist/package/bin/apack.mjs');

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-bundled-cli-')));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** The checkout's packages without `@apackdev/tools`, which the command would hand over to where a pack has it */
function linkPackages(pack: string): void {
  const link = (scope: string, wanted: (name: string) => boolean) => {
    const from = path.join(REPO_ROOT, 'node_modules', scope);
    const to = path.join(pack, 'node_modules', scope);
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from).filter(wanted)) fs.symlinkSync(path.join(from, name), path.join(to, name), 'dir');
  };
  link('', (name) => !name.startsWith('.') && name !== '@apackdev');
  link('@apackdev', (name) => name !== 'tools');
}

const run = (cwd: string, args: string[], env?: NodeJS.ProcessEnv) =>
  runCommand(process.execPath, [BUNDLED_CLI, 'pack', ...args], cwd, { env });

async function scaffold(name: string): Promise<string> {
  const scaffolded = await run(root, ['init', name]);
  expect(scaffolded.code, scaffolded.output).toBe(0);
  const pack = path.join(root, name);
  linkPackages(pack);
  return pack;
}

it('scaffolds a pack and builds it', async () => {
  const pack = await scaffold('demo-pack');
  const built = await run(pack, ['build']);
  expect(built.code, built.output).toBe(0);
  expect(verifyPack(path.join(pack, 'dist')).id).toBe('demo-pack');
});

it('starts a `pack dev` of its own for a question that finds no app', async () => {
  const pack = await scaffold('broken-pack');
  // What `pack dev` does first is build the pack, which ends this one before an app is started
  fs.appendFileSync(path.join(pack, 'pack.ts'), "import './missing.ts';\n");
  const checkout = path.join(root, 'checkout');
  write(checkout, {
    'package.json': fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'),
    'packages/entry-point.mjs': '',
    'packages/main/dist/index.js': '',
    'packages/renderer/dist/index.html': '',
    'node_modules/electron/package.json': '{}',
  });
  const asked = await run(pack, ['drive', '--eval', 'return 1', '--spawn', '--host', checkout], {
    APACK_USER_DATA_DIR: path.join(root, 'data'),
  });
  expect(asked.code, asked.output).toBe(1);
  expect(asked.output).toContain('Could not resolve "./missing.ts"');
});
