// A spec is in the workspace whose source it is about, where a change to that source finds it: every workspace with
// source has a suite, a directory of specs is named after what it covers, and what a spec imports its suite says it reads.
// And every spec is run: one that no configuration of vitest finds reads as coverage and never runs.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { population } from '@apackdev/sdk/testing';
import { relativeSpecifiers, resolveRelative } from '../../../scripts/lib/module-graph.ts';
import { readsFile } from '../../../scripts/lib/runner.ts';
import { suiteOf, SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

const inPackages = (...parts: string[]) => path.join(REPO_ROOT, 'packages', ...parts);
const specs = () => repoFiles('packages').filter((file) => file.endsWith('.spec.ts') && !file.includes('/templates/'));

const imported = new Map<string, readonly string[]>();
/** What a file imports by a path, each as where it is on disk. Read once, since two checks here go over every spec */
function importedByPath(file: string): readonly string[] {
  const known = imported.get(file);
  if (known) return known;
  const targets = relativeSpecifiers(file)
    .map((specifier) => resolveRelative(file, specifier))
    .filter((target) => target !== undefined);
  imported.set(file, targets);
  return targets;
}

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

/** The spec files vitest finds under a configuration, from the repository's root */
async function foundUnder(config: string): Promise<string[]> {
  using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'spec-placement-'));
  const listing = path.join(temporary.path, 'files.json');
  await execFileWhileWorking(
    process.execPath,
    [path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs'), 'list', '--filesOnly', `--json=${listing}`, '--config', path.basename(config)],
    { cwd: path.join(REPO_ROOT, path.dirname(config)) },
  );
  return (JSON.parse(fs.readFileSync(listing, 'utf8')) as { file: string }[]).map(({ file }) => path.relative(REPO_ROOT, file));
}

describe('a spec', () => {
  /** What a spec imports by its path outside its own workspace, which is no module its suite is known to read */
  const reaches = (spec: string) =>
    importedByPath(path.join(REPO_ROOT, spec))
      .map((target) => path.relative(REPO_ROOT, target))
      .filter((target) => !readsFile(suiteOf(spec)!.step, target));

  it('runs again after a change to anything it imports by its path', () => {
    const found = population('specs', specs(), { atLeast: 300 }).flatMap((spec) => reaches(spec).map((target) => `${spec} -> ${target}`));
    expect(found, 'move the spec to the workspace it is about, or name what it reads in `ALSO_READS` (scripts/lib/steps.ts)').toEqual([]);
  });

  it('is one that vitest finds', async () => {
    // The root's two configurations have those of every suite but the pack's and the halves that are neither of the two
    const apart = SUITES.filter(({ ofPack, half }) => ofPack || (half !== 'unit' && half !== 'integration'));
    const configs = ['vitest.config.ts', 'vitest.integration.config.ts', ...apart.map(({ cwd, config }) => path.join(cwd, config))];
    const found = new Set((await Promise.all(configs.map(foundUnder))).flat());
    expect(population('specs', specs(), { atLeast: 300 }).filter((spec) => !found.has(spec))).toEqual([]);
  });
});

/** Specs that list the repository from another half, and why they may */
const LISTS_ELSEWHERE: Record<string, string> = {
  'packages/internal-repo-checks/tests/import-specifiers.integration.spec.ts':
    'the rules of `check:specifiers`, which asks them of every file itself, over files the spec writes',
};

describe('a spec that lists the files of the repository', () => {
  /** Whether a file asks for them: of git, or of the disk from the root down */
  const asks = (file: string): boolean => {
    const text = fs.readFileSync(file, 'utf8');
    if (!/ls-files|readdir|opendir|glob|treePaths|packDirs/.test(text)) return false;
    const isRoot = (node: ts.Node): boolean =>
      ts.isObjectLiteralExpression(node)
        ? node.properties.some((each) => ts.isPropertyAssignment(each) && each.name.getText() === 'cwd' && isRoot(each.initializer))
        : /^repo_?root$/i.test(node.getText());
    const visit = (node: ts.Node): boolean => {
      if (ts.isStringLiteralLike(node) && node.text === 'ls-files') return true;
      if (ts.isCallExpression(node)) {
        const name = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText();
        const lists = /^(readdir|readdirSync|opendir|opendirSync|glob|globSync|treePaths|packDirs)$/.test(name);
        if (lists && (node.arguments.length === 0 || node.arguments.some(isRoot))) return true;
      }
      return ts.forEachChild(node, visit) ?? false;
    };
    return visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  };
  /** Whether a spec does, or what it shares with others: a script that it calls shows it under `npm run chain -- --sealed` */
  const lists = (file: string): boolean =>
    asks(file) || importedByPath(file).some((target) => target.includes('/_support/') && lists(target));
  const listing = () =>
    population(
      'specs that list the files of the repository',
      specs().filter((spec) => lists(path.join(REPO_ROOT, spec))),
      { atLeast: 10 },
    );

  it('is in the half that runs again after a change to any of them', () => {
    const elsewhere = listing().filter((spec) => suiteOf(spec)!.half !== 'tree');
    expect(elsewhere, 'name it `*.tree.spec.ts`').toEqual(Object.keys(LISTS_ELSEWHERE));
  });

  it.each([
    ["execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT });", true],
    ["fs.globSync('**/*.ts', { cwd: REPO_ROOT });", true],
    ['fs.readdirSync(REPO_ROOT, { recursive: true });', true],
    ['packDirs();', true],
    ['treePaths(REPO_ROOT);', true],
    ["fs.readdirSync(path.join(REPO_ROOT, 'packages'));", false],
    ['treePaths(temporary);', false],
    ["write('caller.ts', \"execFileSync('git', ['ls-files']);\");", false],
  ])('is known by what it calls: %s', (text, expected) => {
    using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'spec-placement-'));
    const file = path.join(temporary.path, 'a.spec.ts');
    fs.writeFileSync(file, text);
    expect(lists(file)).toBe(expected);
  });
});
