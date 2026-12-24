// What a pack's dev server was configured from: a change to it is what starts the server again, since the rest of an
// edit Vite follows itself
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { packDevServerInputs } from '../../src/build/fe-bundler.ts';
import { write } from '../_support/pack-builds.ts';

let pack: string;
beforeEach(() => {
  pack = packFixture();
  installUi({ description: 'The kit', exports: { './design/button': './dist/button.js' } });
});
afterEach(() => fs.rmSync(pack, { recursive: true, force: true }));

const installUi = (manifest: object) =>
  write(path.join(pack, 'node_modules/@apackdev/ui'), { 'package.json': JSON.stringify({ name: '@apackdev/ui', ...manifest }) });

it('stands through an edit to the pack and through an install that shares the same modules', async () => {
  const configured = await packDevServerInputs(pack, undefined);
  write(pack, { 'src/sibling.ts': 'export const sibling = 2;\n' });
  installUi({ description: 'The same kit, described again', exports: { './design/button': './dist/button.js' } });
  expect(await packDevServerInputs(pack, undefined)).toBe(configured);
});

it('changes with the modules the app shares, with a pack that bundles its own kit, and with its first frontend', async () => {
  const configured = [await packDevServerInputs(pack, undefined)];
  configured.push(await packDevServerInputs(pack, { bundleUi: true }));
  installUi({ exports: { './design/button': './dist/button.js', './design/dialog': './dist/dialog.js' } });
  configured.push(await packDevServerInputs(pack, undefined));
  write(pack, { 'src/__generated__/pack-entry-fe.ts': 'export {};\n' });
  configured.push(await packDevServerInputs(pack, undefined));
  expect(new Set(configured).size).toBe(configured.length);
});

it("changes with the pack's own Tailwind config, and with what that imports", async () => {
  const configured = [await packDevServerInputs(pack, undefined)];
  write(pack, {
    'tailwind.config.ts': "import { theme } from './theme.ts';\nexport default { content: ['src/**/*.vue'], theme };\n",
    'theme.ts': 'export const theme = {};\n',
  });
  configured.push(await packDevServerInputs(pack, undefined));
  write(pack, { 'theme.ts': "export const theme = { extend: { colors: { proof: '#123456' } } };\n" });
  configured.push(await packDevServerInputs(pack, undefined));
  expect(new Set(configured).size).toBe(configured.length);
});
