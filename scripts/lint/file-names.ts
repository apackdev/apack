// The lint rule `apack/file-names`: an import of a file of one's own names the file that is there, `./rows.ts` and neither
// `./rows` nor `./rows.js`. Node resolves nothing else in a module, and what guesses the rest differs from tool to tool.
// `apack pack validate` asks a pack for the same (`own-modules`); this also repairs it, with `npm run lint:fix`.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Rule } from 'eslint';
import type { Literal } from 'estree';
import { ownModuleFindings } from '@apackdev/host/build/own-module-specifiers';
import { SPECIFIER } from './imports.ts';

/** The folder of the package a file is in */
function packageOf(file: string): string {
  let dir = path.dirname(file);
  while (!fs.existsSync(path.join(dir, 'package.json')) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  return dir;
}

export const fileNames: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [],
    fixable: 'code',
    messages: { none: "'{{specifier}}' names no file: write '{{named}}', or have `npm run lint:fix` write it" },
  },
  create(context) {
    const root = packageOf(context.filename);
    const file = path.relative(root, context.filename);
    const own: { file: string; line: number; specifier: string; node: Rule.Node }[] = [];
    return {
      [SPECIFIER](node: Rule.Node) {
        const specifier = (node as Literal).value as string;
        if (/^[.#]/.test(specifier)) own.push({ file, line: 0, specifier, node });
      },
      'Program:exit'() {
        for (const { node, specifier, named } of own.length === 0 ? [] : ownModuleFindings(root, own)) {
          context.report({ node, messageId: 'none', data: { specifier, named }, fix: (fixer) => fixer.replaceText(node, `'${named}'`) });
        }
      },
    };
  },
};
