import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import ts from 'typescript';
import { readPackTsconfig } from '../../src/build/pack-tsconfig.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A folder holding a pack, whose files are named from the folder, so a case can put one beside the pack */
function packWith(files: Record<string, unknown>): { root: string; at: (file: string) => string } {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-tsconfig-')));
  dirs.push(folder);
  for (const [file, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { root: path.join(folder, 'pack'), at: (file) => path.join(folder, file) };
}

it('is what the pack and everything it extends say, and names each of those files', () => {
  const { root, at } = packWith({
    'pack/tsconfig.json': { extends: ['../shared.json', 'kit/tsconfig.json'], compilerOptions: { strict: false } },
    'shared.json': '// Comments are allowed\n{ "extends": "./deeper.json", "compilerOptions": { "strict": true } }',
    'deeper.json': { compilerOptions: { target: 'es2022' } },
    'pack/node_modules/kit/tsconfig.json': { compilerOptions: { jsx: 'preserve' } },
    'pack/node_modules/kit/package.json': { name: 'kit' },
  });
  const { options, files } = readPackTsconfig(root)!;
  expect(options).toMatchObject({ strict: false, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.Preserve });
  expect(files[0]).toBe(at('pack/tsconfig.json'));
  expect(files.slice(1).sort()).toEqual([at('deeper.json'), at('pack/node_modules/kit/tsconfig.json'), at('shared.json')]);
});

it('says which declaration files it includes', () => {
  const { root, at } = packWith({
    'pack/tsconfig.json': { include: ['src'] },
    'pack/src/globals.d.ts': '',
    'pack/src/nested/legacy.d.cts': '',
    'pack/src/index.ts': '',
    'pack/other/globals.d.ts': '',
  });
  expect([...readPackTsconfig(root)!.declarations].sort()).toEqual([at('pack/src/globals.d.ts'), at('pack/src/nested/legacy.d.cts')]);
});

it('is nothing for a pack that has none', () => {
  expect(readPackTsconfig(packWith({ 'tsconfig.json': {}, 'pack/package.json': {} }).root)).toBeUndefined();
});

it.each([
  ['a syntax error', '{ "compilerOptions": { "strict": true, ', "'}' expected"],
  ['a base that is not there', { extends: '../missing.json' }, 'missing.json'],
  ['a base that extends it back', { extends: './tsconfig.json' }, 'Circularity'],
  ['a value no option takes', { compilerOptions: { target: 'es1' } }, "'--target'"],
])('refuses %s, saying which', (_, tsconfig, problem) => {
  const { root } = packWith({ 'pack/tsconfig.json': tsconfig });
  expect(() => readPackTsconfig(root)).toThrow(/^tsconfig\.json could not be read: /);
  expect(() => readPackTsconfig(root)).toThrow(problem);
});
