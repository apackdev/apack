// A spec is in the workspace whose source it is about, where a change to that source finds it: every workspace with
// source has a suite, and a directory of specs is named after what it covers. One that asks something of the whole
// repository runs after a change to any of it, and one over the pack that the app ships after that pack's build. And every
// spec is run: one that no configuration of vitest finds reads as coverage and never runs.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { population } from '@apackdev/sdk/testing';
import { isUnder } from '../../../scripts/lib/runner.ts';
import { suiteOf, SUITES, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

const inPackages = (...parts: string[]) => path.join(REPO_ROOT, 'packages', ...parts);
const specs = () => repoFiles((file) => /^packages\/.*\.spec\.ts$/.test(file) && !file.includes('/templates/'));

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

it('every spec is one that vitest finds', async () => {
  // The root's two configurations have those of every suite but the pack's and the halves that are neither of the two
  const apart = SUITES.filter(({ ofPack, half }) => ofPack || (half !== 'unit' && half !== 'integration'));
  const configs = new Set(['vitest.config.ts', 'vitest.integration.config.ts', ...apart.map(({ cwd, config }) => path.join(cwd, config))]);
  const found = new Set((await Promise.all([...configs].map(foundUnder))).flat());
  expect(population('specs', specs(), { atLeast: 300 }).filter((spec) => !found.has(spec))).toEqual([]);
});

describe('a spec that lists the files of the repository', () => {
  /** Whether a file asks for them: of git, or of the disk from the root down */
  const asks = (file: string): boolean => {
    const text = fs.readFileSync(file, 'utf8');
    if (!/ls-files|readdir|opendir|glob|treePaths/.test(text)) return false;
    const isRoot = (node: ts.Node): boolean =>
      ts.isObjectLiteralExpression(node)
        ? node.properties.some((each) => ts.isPropertyAssignment(each) && each.name.getText() === 'cwd' && isRoot(each.initializer))
        : /^repo_?root$/i.test(node.getText());
    const visit = (node: ts.Node): boolean => {
      if (ts.isStringLiteralLike(node) && node.text === 'ls-files') return true;
      if (ts.isCallExpression(node)) {
        const name = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText();
        const lists = /^(readdir|readdirSync|opendir|opendirSync|glob|globSync|treePaths)$/.test(name);
        if (lists && node.arguments.some(isRoot)) return true;
      }
      return ts.forEachChild(node, visit) ?? false;
    };
    return visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  };
  /** Whether a spec does, or what it shares with others: a script that it calls shows it under `npm run chain -- --sealed` */
  const lists = (file: string): boolean => {
    if (asks(file)) return true;
    const { importedFiles } = ts.preProcessFile(fs.readFileSync(file, 'utf8'));
    const shared = importedFiles.filter(({ fileName }) => fileName.includes('_support/'));
    const options = { moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true };
    return shared.some(({ fileName }) => {
      const { resolvedModule } = ts.resolveModuleName(fileName, file, options, ts.sys);
      if (!resolvedModule) throw new Error(`${path.relative(REPO_ROOT, file)} imports ${fileName}, and no such file is there`);
      return lists(resolvedModule.resolvedFileName);
    });
  };

  it('is in the half that runs again after a change to any of them', () => {
    const listing = population(
      'specs that list the files of the repository',
      specs().filter((spec) => lists(path.join(REPO_ROOT, spec))),
      { atLeast: 5 },
    );
    expect(
      listing.filter((spec) => suiteOf(spec)!.half !== 'tree'),
      'name it `*.tree.spec.ts`',
    ).toEqual([]);
  });

  it.each([
    ["execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT });", true],
    ["fs.globSync('**/*.ts', { cwd: REPO_ROOT });", true],
    ['fs.readdirSync(REPO_ROOT, { recursive: true });', true],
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

  // As two branches leave one that join without a conflict: the one removes a module, and the other adds a spec with it
  it('is named with what it imports, when that is gone', () => {
    using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'spec-placement-'));
    const file = path.join(temporary.path, 'a.spec.ts');
    fs.writeFileSync(file, "import { answered } from './_support/gone.ts';");
    expect(() => lists(file)).toThrow(/a\.spec\.ts imports \.\/_support\/gone\.ts, and no such file is there/);
  });
});

describe('a spec over the pack that the app ships', () => {
  /** The strings of a module that name the pack's folder, by itself or within a path. A comment is no string */
  const namesOfPack = (text: string): string[] => {
    const named: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
        if (/(^|[\\/])default-setup([\\/]|$)/.test(node.text)) named.push(node.text);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile('spec.ts', text, ts.ScriptTarget.Latest));
    return named;
  };

  it('is in the half that waits for its build, and no other module beside it names the pack', () => {
    const { cwd } = SUITES.find(({ half }) => half === 'shipped')!;
    const modules = population(
      `the modules of the specs in ${cwd}`,
      repoFiles((file) => isUnder(file, `${cwd}/tests`) && file.endsWith('.ts')),
      { atLeast: 50 },
    );
    expect(
      modules.filter((file) => namesOfPack(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')).length > 0),
      'name the spec *.shipped.spec.ts, or give it a pack of its own',
    ).toEqual(modules.filter((file) => file.endsWith('.shipped.spec.ts')));
  });

  it('is known however it names it', () => {
    const module = [
      "const joined = path.join(REPO_ROOT, 'packages', 'default-setup', 'dist');",
      "const relative = new URL('../../../default-setup/', import.meta.url);",
      'const text = `${REPO_ROOT}/packages/default-setup/dist`;',
      "const script = 'npm run build:default-setup';",
      '// packages/default-setup/dist',
    ];
    expect(namesOfPack(module.join('\n'))).toEqual(['default-setup', '../../../default-setup/', '/packages/default-setup/dist']);
  });
});
