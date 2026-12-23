// `apack pack add step|artifact|block|service|migration|flow`: what the app gets of each, and that its files type-check as
// they are written. That a pack with one of everything builds and passes its tests is `scaffold.integration.spec.ts`; how
// `pack.ts` and a `feature.ts` are written into is `definition.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { packRuleProblems } from '../../src/build/pack-rules.ts';
import { validatePack } from '../../src/commands/validate.ts';
import { callCli } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

packagesBuiltOrRefuse('npm run packages:ensure');

const FEATURE = 'src/features/demoPack';

/** Each run of `apack pack add` in the shared pack */
const ADDED = [
  ['step', 'my-step'],
  ['step', 'heart-beat', '--trigger'],
  ['artifact', 'chart'],
  ['artifact', 'table', '--icon', 'Table2'],
  ['block', 'rating'],
  ['block', 'color-picker', '--input'],
  ['service', 'link-cache'],
  ['migration', '0.2.0'],
  ['migration', '--version', '0.10.1'],
  // A migration targets a release, so one for a prerelease is that release's
  ['migration', '0.11.0-beta.1'],
  // The same version of the app is another migration
  ['migration', '0.2.0', '--app'],
  // `--app` names no version, so it is the pack's own
  ['migration', '--app'],
];

let parent: string;
let pack: string;

/** A pack as `apack pack init` writes one, with the checkout's packages */
async function scaffolded(name: string): Promise<string> {
  const { code, output } = await callCli(parent, 'init', [name]);
  expect(code, output).toBe(0);
  const root = path.join(parent, name);
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  return root;
}

async function add(root: string, ...args: string[]): Promise<void> {
  const { code, output } = await callCli(root, 'add', args);
  expect(code, output).toBe(0);
}

/** What a command that writes nothing says */
async function refused(root: string, ...args: string[]): Promise<string> {
  const written = () =>
    fs
      .readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /(?:src|tests|demo-pack|flow-pack)$|\/src\/(?!__generated__)/.test(entry.parentPath))
      .map((entry) => [entry.name, fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8')]);
  const before = written();
  const { code, output } = await callCli(root, 'add', args);
  expect(code).toBe(1);
  expect(written()).toEqual(before);
  return output;
}

beforeAll(async () => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-add-extensions-')));
  pack = await scaffolded('demo-pack');
  for (const args of ADDED) await add(pack, ...args);
});
afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

it('gives the app each part, under the name it was asked for', async () => {
  const { diagnostics, manifest } = await validatePack(pack);
  expect(diagnostics).toEqual([]);
  const { features, migrations } = manifest!.definition!;
  const { steps, artifacts, blocks, services } = features.demoPack!;
  expect({ steps, artifacts, services }).toMatchObject({
    steps: {
      'my-step': { node: { label: 'My Step' }, build: { compile: true } },
      'heart-beat': { node: { label: 'Heart Beat' }, trigger: { compile: true } },
    },
    artifacts: { chart: { icon: 'FileText', fe: true }, table: { icon: 'Table2', fe: true } },
    services: ['linkCache'],
  });
  // A block shows something, unless it says that it asks
  expect(blocks).toEqual({ rating: { fe: true }, 'color-picker': { kind: 'input', fe: true } });
  expect([Object.keys(migrations!.pack!), Object.keys(migrations!.app!)]).toEqual([
    ['0.2.0', '0.10.1', '0.11.0'],
    ['0.2.0', '0.1.0'],
  ]);
});

it('names its own modules by the file that is there', () => {
  expect([...packRuleProblems(pack, ['src', 'tests'])]).toEqual([]);
});

it('type-checks, its components as well', async () => {
  fs.writeFileSync(
    path.join(pack, 'tsconfig.sfc.json'),
    JSON.stringify({ extends: './tsconfig.json', include: ['pack.ts', 'src/**/*.ts', 'src/**/*.vue', 'tests/**/*.ts'] }),
  );
  const vueTsc = path.join(REPO_ROOT, 'node_modules', '.bin', 'vue-tsc');
  const { code, output } = await runCommand(vueTsc, ['--noEmit', '-p', 'tsconfig.sfc.json'], pack);
  expect(code, output).toBe(0);
});

it.each([
  [['step', 'my-step'], `${FEATURE}/feature.ts already has steps.my-step`],
  [['artifact', 'chart'], `${FEATURE}/feature.ts already has artifacts.chart`],
  [['block', 'rating'], `${FEATURE}/feature.ts already has blocks.rating`],
  [['service', 'link-cache'], `${FEATURE}/feature.ts already has services.linkCache`],
  [['migration', '0.2.0'], 'pack.ts already has migrations.pack.0.2.0'],
  [['migration', 'banana'], '"banana" is not a version a migration can target'],
  [['migration', '1.0'], '"1.0" is not a version a migration can target'],
  [['step', 'ping', '--feature', 'notes'], 'pack.ts lists no feature "notes". It has: demoPack'],
])('refuses %j, and writes nothing', async (args, problem) => {
  expect(await refused(pack, ...args)).toContain(problem);
});

it('writes a flow of a trigger and a step the pack defines, and says which of them it lacks', async () => {
  const root = await scaffolded('flow-pack');
  expect(await refused(root, 'flow', 'onboarding')).toContain('defines no trigger. Add one first: apack pack add step <type> --trigger');
  await add(root, 'step', 'heart-beat', '--trigger');
  expect(await refused(root, 'flow', 'onboarding')).toMatch(/defines no step\. Add one first: apack pack add step <type>$/m);
  await add(root, 'step', 'ping');
  await add(root, 'flow', 'onboarding');
  expect(fs.readFileSync(path.join(root, 'src/content/flows/onboarding.ts'), 'utf8')).toContain(
    "'Onboarding': [{ 'heartBeat': 'change me', exits: [[{ type: 'ping' }]] }]",
  );
});
