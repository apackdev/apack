// `apack pack validate` of a pack that is a `pack.ts`: its modules are run, so what they throw is what it says.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { definedPackFixture } from '@apackdev/sdk/testing/pack-fixture';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { validatePack } from '../../src/commands/validate.ts';
import { tsconfig, write } from '../_support/pack-builds.ts';

packagesBuiltOrRefuse('npm run packages:ensure');

let root: string;
beforeEach(() => {
  root = fs.realpathSync(definedPackFixture({ nodeModules: path.join(REPO_ROOT, 'node_modules'), files: { 'tsconfig.json': tsconfig } }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** What the memos feature is, with `parts` beside its page */
const memos = (parts: string, imports = '') => ({
  'src/features/memos/feature.ts': `import { defineFeature } from '@apackdev/sdk/define';
${imports}
export const memos = defineFeature({
  description: 'Fixture memos',
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
  ${parts}
});
`,
});

const machine = (states: string) => ({
  'src/features/memos/be/system.ts': `import { state } from '@apackdev/state';
export const memosSystem = state<{ states: { idle: {}; busy: {} } }, { type: 'START' }>()({ initial: 'idle', states: { ${states} } });
`,
});

it('says that a pack is valid, builds nothing, and leaves the doors it wrote', async () => {
  write(root, {
    ...memos('system: memosSystem,', "import { memosSystem } from './be/system.ts';"),
    ...machine("idle: { on: { START: () => ({ at: 'busy' }) } }, busy: {}"),
  });
  const { status, diagnostics, skippedChecks, manifest, build } = await validatePack(root);
  expect(diagnostics).toEqual([]);
  expect(skippedChecks).toEqual([]);
  expect(status).toBe('valid');
  expect(manifest).toMatchObject({ id: 'demo-pack', features: { memos: { description: 'Fixture memos' } } });
  expect(build).toEqual({ status: 'none' });
  expect(fs.existsSync(path.join(root, 'dist'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'src/__generated__/ears.ts'))).toBe(true);
});

it('names each thing that has to change, and goes on to the rules', async () => {
  write(root, {
    ...memos("settingsForm: './gone.vue', settings: {},"),
    'src/features/memos/be/log.ts': "console.log('sample');\n",
  });
  fs.rmSync(path.join(root, 'src/features/memos/page.vue'));
  const { status, diagnostics } = await validatePack(root);
  expect(status).toBe('invalid');
  expect(diagnostics.map(({ code }) => code)).toEqual(['definition', 'definition', 'rule.backend-console']);
  expect(diagnostics.map(({ message }) => message).join('\n')).toMatch(/memos\/(page|gone)\.vue[^]*memos\/(page|gone)\.vue/);
});

it('says what a machine of a feature cannot do, and which feature the pack leaves out', async () => {
  write(root, {
    ...memos('system: memosSystem,', "import { memosSystem } from './be/system.ts';"),
    ...machine('idle: { on: { START: () => {} } }, busy: {}'),
    'src/features/boards/feature.ts': '',
  });
  const { diagnostics } = await validatePack(root);
  expect(diagnostics).toEqual([
    expect.objectContaining({ code: 'definition', severity: 'warning', message: expect.stringContaining("doesn't list boards") }),
    expect.objectContaining({ code: 'state-graph.defect', severity: 'error', path: ['features', 'memos', 'system'] }),
  ]);
});
