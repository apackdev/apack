// The compiler and what applies compiled content know no pack's entity types
import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { population } from '@apackdev/sdk/testing';

const PACKAGES = path.resolve(import.meta.dirname, '../..');
const SCANNED = ['apack-sdk/src/build', 'apack-sdk/src/content', 'apack-pack-build/src'];

/** The entity types of the pack the app ships */
const ENTITY_TYPES = population(
  "the shipped pack's entity types",
  sourceFiles(path.join(PACKAGES, 'default-setup/src/features'))
    .filter((file) => path.basename(file) === 'entities.ts')
    .flatMap((file) => [...fs.readFileSync(file, 'utf-8').matchAll(/^export const (\w+) = entity\(/gm)].map(([, name]) => name)),
);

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
  for (const file of SCANNED.flatMap((dir) => sourceFiles(path.join(root, dir)))) {
    const relative = path.relative(root, file).split(path.sep).join('/');
    fs.readFileSync(file, 'utf-8')
      .split('\n')
      .forEach((line, index) => {
        if (named.test(line)) found.push(`${relative}:${index + 1}: ${line.trim()}`);
      });
  }
  return found;
}

it('has the compiler, and what applies what it compiled, name no entity type of a pack', () => {
  expect(findPackContentSpecifics()).toEqual([]);
});
