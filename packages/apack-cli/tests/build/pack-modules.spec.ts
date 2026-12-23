// How a build loads the modules of a pack that it runs. What a whole build makes of them is
// `pack-build.integration.spec.ts`.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { loadPackModules } from '../../src/build/pack-modules.ts';
import { write } from '../_support/pack-builds.ts';

let parent: string;
beforeEach(() => {
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-modules-')));
});
afterEach(() => fs.rmSync(parent, { recursive: true, force: true }));

it("takes a pack's TypeScript for ES modules, whatever the package.json above it says", async () => {
  write(parent, {
    // It says nothing of its modules, and there is none above the file outside
    'pack/package.json': JSON.stringify({ name: 'untyped' }),
    'pack/tsconfig.json': '{}',
    'pack/src/rows.ts': `import { own } from './own';
import { outside } from '../../outside/shared.ts';
import { answer } from 'commonjs-package';
export default [own, outside, answer];
`,
    'pack/src/own.ts': "export const own: string = 'own';\n",
    'outside/shared.ts': "export const outside: string = 'outside';\n",
    'pack/node_modules/commonjs-package/package.json': JSON.stringify({ name: 'commonjs-package', main: 'index.js' }),
    'pack/node_modules/commonjs-package/index.js': "exports.answer = require('./answer');\n",
    'pack/node_modules/commonjs-package/answer.js': 'module.exports = 42;\n',
  });
  const entry = path.join(parent, 'pack/src/rows.ts');
  await using modules = await loadPackModules(path.join(parent, 'pack'));
  expect((await modules.importModule(entry)).default).toEqual(['own', 'outside', 42]);
  expect([...modules.read].map((file) => path.relative(parent, file).split(path.sep).join('/'))).toEqual(
    expect.arrayContaining(['pack/src/rows.ts', 'pack/src/own.ts', 'outside/shared.ts']),
  );
});

it('loads the files anew for each loader, so a second build runs what was saved since the first', async () => {
  const entry = path.join(parent, 'pack/src/rows.ts');
  const load = async () => {
    await using modules = await loadPackModules(path.join(parent, 'pack'));
    return (await modules.importModule(entry)).default;
  };
  write(parent, {
    'pack/package.json': JSON.stringify({ name: 'typed', type: 'module' }),
    'pack/src/rows.ts': "export { own as default } from './own.ts';\n",
    'pack/src/own.ts': "export const own = 'first';\n",
  });
  expect(await load()).toBe('first');
  write(parent, { 'pack/src/own.ts': "export const own = 'second';\n" });
  expect(await load()).toBe('second');
});
