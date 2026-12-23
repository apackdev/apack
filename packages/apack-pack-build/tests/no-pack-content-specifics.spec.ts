// The compiler and what applies compiled content know no pack's entity types. A name that has to be there needs a reason in
// ALLOWED, not a quiet exception.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { SDK_ENTITIES } from '@apackdev/sdk/types';
import { population } from '@apackdev/sdk/testing';

const PACKAGES = path.resolve(import.meta.dirname, '../..');
const SCANNED = ['apack-sdk/src/build', 'apack-sdk/src/content', 'apack-pack-build/src'];
const DECLARATION_SCHEMA = 'apack-pack-format/src/declaration-schema.ts';

/** The entity types of the pack the app ships, but for those that are the SDK's too */
const ENTITY_TYPES = population(
  "the shipped pack's entity types",
  sourceFiles(path.join(PACKAGES, 'default-setup/src/features'))
    .filter((file) => path.basename(file) === 'entities.ts')
    .flatMap((file) => [...fs.readFileSync(file, 'utf-8').matchAll(/^export const (\w+) = entity\(/gm)].map(([, name]) => name)),
).filter((name) => !(name in SDK_ENTITIES));

/** `file:line` substrings that name one of them for another reason */
const ALLOWED: Record<string, string> = {
  'apack-pack-build/src/generate/ears.ts:ShortCodeOf<': 'an example of what a dependent writes',
};

/**
 * **Refuses an empty walk.** Every case here filters this for offenders and asserts the result is empty,
 * which passes for nothing when the walk itself found no files — a moved package or a renamed source
 * directory would read as the rule holding.
 */
function sourceFiles(dir: string): string[] {
  return [...population(`sdk build sources under ${dir}`, _sourceFiles(dir))];
}

function _sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? _sourceFiles(file) : entry.name.endsWith('.ts') ? [file] : [];
  });
}

function findPackContentSpecifics(root: string = PACKAGES): string[] {
  const found: string[] = [];
  // As code names one: `Message` is what esbuild calls a warning too
  const named = new RegExp(`(['"\`])(${ENTITY_TYPES.join('|')})\\1`);
  for (const file of [...SCANNED.flatMap((dir) => sourceFiles(path.join(root, dir))), path.join(root, DECLARATION_SCHEMA)]) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    fs.readFileSync(file, 'utf-8')
      .split('\n')
      .forEach((line, index) => {
        if (!named.test(line)) return;
        if (
          Object.keys(ALLOWED).some((allowed) => {
            const [allowedFile, text] = [allowed.slice(0, allowed.indexOf(':')), allowed.slice(allowed.indexOf(':') + 1)];
            return allowedFile === relative && line.includes(text);
          })
        )
          return;
        found.push(`${relative}:${index + 1}: ${line.trim()}`);
      });
  }
  return found;
}

it('has the compiler, and what applies what it compiled, name no entity type of a pack', () => {
  expect(findPackContentSpecifics()).toEqual([]);
});
