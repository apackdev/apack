// `apack pack add feature`: what it refuses, having written nothing, and the files and lines a feature starts as. That those
// build, type-check and pass their tests is `scaffold.integration.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDefinition } from '../../src/commands/add/definition.ts';
import { callCli, packageJson, write } from '../_support/pack-builds.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-add-feature-'));
  write(root, {
    'package.json': packageJson('demo-pack'),
    'pack.ts':
      "import { definePack } from '@apackdev/sdk/define';\n\nexport default definePack({ id: 'demo-pack', name: 'Demo', features: {} });\n",
  });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const add = (...args: string[]) => callCli(root, 'add', ['feature', ...args]);
const files = () => fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).sort();
/** What a definition says at `at` */
const said = (file: string, ...at: string[]) => openDefinition(root, file).read(at)?.getText();

it.each([
  [['memos'], '--description <purpose> is required'],
  [['memos', '--description', ''], '--description <purpose> is required'],
  [['my-memos', '--description', 'Memos'], 'must start with a lowercase letter and contain only letters and digits'],
  [['export', '--description', 'Exports'], '"export" is a word of the language'],
  [['git', '--description', 'Git', '--system-only', '--label', 'Git'], '--label and --icon cannot be used with --system-only'],
  [['git', '--description', 'Git', '--system-only', '--icon', 'GitBranch'], '--label and --icon cannot be used with --system-only'],
  [['git', '--description', 'Git', '--designation', ' '], '--designation <role> must not be blank'],
])('refuses %j, and writes nothing', async (args, problem) => {
  const before = files();
  const { code, output } = await add(...args);
  expect(code).toBe(1);
  expect(output).toContain(problem);
  expect(files()).toEqual(before);
  expect(said('pack.ts', 'features')).toBe('{}');
});

it('writes one with a page, and lists it in the pack', async () => {
  const { code, output } = await add('memos', '--description', "The user's memos", '--designation', 'inbox');
  expect(code, output).toBe(0);
  expect(files().filter((file) => /^(?:src|tests)\/features\/.*\.\w+$/.test(file))).toEqual([
    'src/features/memos/entities.ts',
    'src/features/memos/feature.ts',
    'src/features/memos/page.vue',
    'tests/features/memos.spec.ts',
  ]);
  expect(said('pack.ts', 'features')).toBe('{ memos }');
  expect(fs.readFileSync(path.join(root, 'pack.ts'), 'utf8')).toContain("import { memos } from './src/features/memos/feature.ts';");
  const feature = 'src/features/memos/feature.ts';
  expect(said(feature, 'description')).toBe("'The user\\'s memos'");
  expect(said(feature, 'surface')).toBe("{ label: 'Memos', icon: 'Box', page: './page.vue' }");
  // The part it plays, which need not be its name
  expect(said(feature, 'designation')).toBe("'inbox'");
  // Reading the pack takes its packages, which aren't here
  expect(output).toMatch(/src\/__generated__\/ not generated: .*Run: npm install/);
});

it('writes one that is a machine and nothing else', async () => {
  const { code, output } = await add('git', '--description', 'Git operations', '--system-only');
  expect(code, output).toBe(0);
  expect(files().filter((file) => /^src\/features\/.*\.\w+$/.test(file))).toEqual([
    'src/features/git/be/contract.ts',
    'src/features/git/be/system.ts',
    'src/features/git/feature.ts',
  ]);
  expect(said('src/features/git/feature.ts', 'system')).toBe('gitSystem');
  expect(said('src/features/git/feature.ts', 'surface')).toBeUndefined();
});
