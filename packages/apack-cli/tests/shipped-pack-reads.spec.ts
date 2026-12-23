// Only the specs in `tests/default-pack/` read the pack the app ships, so only they wait for its build and run again when
// it changes (`vitest.integration.config.ts`). A spec elsewhere builds the pack it needs, or writes one sealed
// (`_support/sealed-pack.ts`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const TESTS = import.meta.dirname;
const DEFAULT_PACK = path.join(TESTS, 'default-pack');

/** The strings of a module that name the shipped pack's folder, by itself or within a path. A comment is no string */
function shippedPackNames(text: string): string[] {
  const named: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      if (/(^|[\\/])default-setup([\\/]|$)/.test(node.text)) named.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('spec.ts', text, ts.ScriptTarget.Latest));
  return named;
}

const modules = (directory: string): string[] =>
  fs
    .readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => path.join(directory, file));

it('is read by the specs in the folder for it, and named by no other', () => {
  const named = modules(TESTS)
    .filter((file) => file !== import.meta.filename)
    .map((file) => ({ file, names: shippedPackNames(fs.readFileSync(file, 'utf8')) }))
    .filter(({ names }) => names.length > 0);
  const within = named.filter(({ file }) => file.startsWith(DEFAULT_PACK + path.sep));
  expect(within.map(({ file }) => file).sort()).toEqual(modules(DEFAULT_PACK).sort());
  expect(
    named.filter((entry) => !within.includes(entry)).map(({ file, names }) => `${path.relative(TESTS, file)}: ${names.join(', ')}`),
    'move the spec to tests/default-pack, or give it a pack of its own',
  ).toEqual([]);
});

it('is found however a spec names it', () => {
  const module = [
    "const joined = path.join(REPO_ROOT, 'packages', 'default-setup', 'dist');",
    "const relative = new URL('../../../default-setup/', import.meta.url);",
    'const text = `${REPO_ROOT}/packages/default-setup/dist`;',
    "const script = 'npm run build:default-setup';",
    '// packages/default-setup/dist',
  ];
  expect(shippedPackNames(module.join('\n'))).toEqual(['default-setup', '../../../default-setup/', '/packages/default-setup/dist']);
});
