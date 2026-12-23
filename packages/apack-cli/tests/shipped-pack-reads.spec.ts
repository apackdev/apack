// Only the specs named `*.shipped.spec.ts` read the pack the app ships, so only they wait for its build and run again when
// it changes (`vitest.shipped.config.ts`). Any other builds the pack it needs, or writes one sealed
// (`_support/sealed-pack.ts`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const TESTS = import.meta.dirname;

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

it('is read by the specs named for it, and by no other module', () => {
  const modules = fs.readdirSync(TESTS, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
  const reads = modules
    .filter((file) => path.join(TESTS, file) !== import.meta.filename)
    .map((file) => ({ file, names: shippedPackNames(fs.readFileSync(path.join(TESTS, file), 'utf8')) }))
    .filter(({ names }) => names.length > 0);
  const shipped = modules.filter((file) => file.endsWith('.shipped.spec.ts'));
  expect(shipped.filter((file) => !reads.some((read) => read.file === file))).toEqual([]);
  expect(
    reads.filter(({ file }) => !shipped.includes(file)).map(({ file, names }) => `${file}: ${names.join(', ')}`),
    'name the spec *.shipped.spec.ts, or give it a pack of its own',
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
