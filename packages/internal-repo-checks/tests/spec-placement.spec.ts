// A spec is in the workspace whose source it is about, where a change to that source finds it: every workspace with
// source has a suite, a directory of specs is named after what it covers, and what a spec imports its suite says it reads.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { population } from '@apackdev/sdk/testing';
import { relativeSpecifiers, resolveRelative } from '../../../scripts/lib/module-graph.ts';
import { readsFile } from '../../../scripts/lib/runner.ts';
import { suiteOf, SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

const inPackages = (...parts: string[]) => path.join(REPO_ROOT, 'packages', ...parts);
const specs = () => repoFiles('packages').filter((file) => file.endsWith('.spec.ts') && !file.includes('/templates/'));

describe('a workspace with source', () => {
  it('has a suite', () => {
    const withSource = population(
      'workspaces with source',
      [...WORKSPACES.keys()].filter((dir) => fs.existsSync(inPackages(dir, 'src'))),
      { atLeast: 10 },
    );
    const withSuite = new Set(SUITES.map(({ cwd }) => path.basename(cwd)));
    expect(withSource.filter((dir) => !withSuite.has(dir))).toEqual([]);
  });
});

/**
 * Directories of specs that are about another workspace's source, and why they are where they are. `_support` and any
 * other directory with an underscore holds what specs share
 */
const ABOUT_ANOTHER: Record<string, string> = {
  'apack-cli/harness': "@apackdev/testing's harness as a pack's tests get it, which the CLI's commands start",
};

describe('a directory of specs', () => {
  /** Every directory under a workspace's `tests/` that a spec is in, as `<workspace>/<path under tests>` */
  const directories = () => {
    const found = new Set<string>();
    for (const spec of specs()) {
      const [, dir, , ...below] = spec.split('/');
      const parts = below.slice(0, -1);
      if (!parts.some((part) => part.startsWith('_'))) parts.forEach((_, at) => found.add([dir, ...parts.slice(0, at + 1)].join('/')));
    }
    return population('directories of specs', [...found], { atLeast: 50 });
  };
  /** Whether a workspace's source has that directory, or a module of that name. This one's is the repository's scripts */
  const isOfSource = (directory: string) => {
    const [dir, ...below] = directory.split('/');
    const source = dir === 'internal-repo-checks' ? path.join(REPO_ROOT, 'scripts', ...below) : inPackages(dir!, 'src', ...below);
    return ['', '.ts', '.tsx', '.mts', '.vue'].some((extension) => fs.existsSync(source + extension));
  };

  it('is named after the source its specs are about', () => {
    expect(directories().filter((directory) => !isOfSource(directory) && !(directory in ABOUT_ANOTHER))).toEqual([]);
  });

  it('is listed as about another workspace only while it is', () => {
    const present = new Set(directories());
    expect(Object.keys(ABOUT_ANOTHER).filter((directory) => !present.has(directory) || isOfSource(directory))).toEqual([]);
  });
});

describe('a spec', () => {
  /** What a spec imports by its path outside its own workspace, which is no module its suite is known to read */
  const reaches = (spec: string) =>
    relativeSpecifiers(path.join(REPO_ROOT, spec))
      .map((specifier) => resolveRelative(path.join(REPO_ROOT, spec), specifier))
      .filter((target) => target !== undefined)
      .map((target) => path.relative(REPO_ROOT, target))
      .filter((target) => !readsFile(suiteOf(spec)!.step, target));

  it('runs again after a change to anything it imports by its path', () => {
    const found = population('specs', specs(), { atLeast: 300 }).flatMap((spec) => reaches(spec).map((target) => `${spec} -> ${target}`));
    expect(found, 'move the spec to the workspace it is about, or name what it reads in `ALSO_READS` (scripts/lib/steps.ts)').toEqual([]);
  });
});
