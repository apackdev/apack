// A rule that is turned on or off for some files is, for files there are: a folder that got another name takes the rule with
// it, and nothing else would say that it holds nowhere now.
import * as path from 'node:path';
import type { Linter } from 'eslint';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import eslintConfig from '../../../../eslint.config.ts';
import { isUnder } from '../../../../scripts/lib/runner.ts';
import { APART } from '../../../../scripts/lint/imports.ts';
import { repoFiles } from '../_support/repo-files.ts';

interface Scope {
  readonly files?: readonly string[];
}

const oxlintConfig = ts.readConfigFile(path.join(REPO_ROOT, '.oxlintrc.json'), ts.sys.readFile).config as {
  readonly ignorePatterns: readonly string[];
  readonly overrides: readonly Scope[];
};
const ours = (eslintConfig as readonly Linter.Config[]).filter(({ name }) => name?.startsWith('apack/')) as readonly Scope[];

/** `a/{b,c}` as `a/b` and `a/c`, each of which has to be there */
function each(pattern: string): string[] {
  const [all, choice] = /\{([^{}]*)\}/.exec(pattern) ?? [];
  return all === undefined ? [pattern] : choice!.split(',').flatMap((one) => each(pattern.replace(all, one)));
}

it.each([
  ['.oxlintrc.json', [...oxlintConfig.ignorePatterns, ...oxlintConfig.overrides.flatMap(({ files = [] }) => files)]],
  ['eslint.config.ts', ours.flatMap(({ files = [] }) => files)],
])('the files that %s names are there', (_, patterns) => {
  const files = repoFiles();
  const gone = population('patterns', patterns, { atLeast: 5 })
    .flatMap(each)
    .filter((pattern) => !files.some((file) => path.matchesGlob(file, pattern)));
  expect(gone).toEqual([]);
});

it('the folders that stand on their own are there', () => {
  const files = repoFiles();
  expect(Object.keys(APART).filter((folder) => !files.some((file) => isUnder(file, folder)))).toEqual([]);
});
