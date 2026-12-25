#!/usr/bin/env node
// Packs @apackdev/pack-format for whoever reads packs outside this repository, as the file that npm installs: the reader in one
// module, its types in one file that names none of our packages, and the release of a pack for a reader's tests to read.
//
//   npm run pack-format:tarball -- <the folder it goes into>
//
// A commit gives the same bytes each time. Nothing here publishes them.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { build } from 'esbuild';
import { rollup } from 'rollup';
import { dts } from 'rollup-plugin-dts';
import * as tar from 'tar';
import ts from 'typescript';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { SOURCE_CONDITION } from '@apackdev/host/build/source-resolution';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { BareImports } from './lib/published-imports.ts';
import { isUnder, treePaths } from './lib/runner.ts';

const PACKAGE = path.join(REPO_ROOT, 'packages/pack-format');
const ENTRY = path.join(PACKAGE, 'src/index.ts');
/** The pack whose release is the example, since it has something of nearly everything that a pack can have */
const EXAMPLE = 'tests/packs/external-pack';

/** Written into the package. No registry has these, and all else that is imported is what the package asks for */
const isOurs = (specifier: string): boolean => /^@(?:apackdev|elmdb)\//.test(specifier);
const isPackage = (specifier: string): boolean => !/^[.#/\0]/.test(specifier) && !path.isAbsolute(specifier);

/** Neither a hook's repository nor a person's own configuration, and one date, so git does the same wherever and whenever this runs */
const environment: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};
async function run(cwd: string, command: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileWhileWorking(command, args, { cwd, env: environment });
  return stdout.trim();
}

async function bundleModule(file: string): Promise<void> {
  await build({
    entryPoints: [ENTRY],
    outfile: file,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2024',
    conditions: [SOURCE_CONDITION],
    logLevel: 'warning',
    plugins: [
      {
        name: 'leave-out-what-is-not-ours',
        setup: (bundler) =>
          bundler.onResolve({ filter: /^[^./]/ }, ({ kind, path: specifier }) =>
            kind === 'entry-point' || isOurs(specifier) ? undefined : { path: specifier, external: true },
          ),
      },
    ],
  });
}

async function bundleDeclarations(file: string): Promise<void> {
  const compilerOptions: ts.CompilerOptions = {
    customConditions: [SOURCE_CONDITION],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ES2024,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
    strict: true,
  };
  await using bundle = await rollup({
    input: ENTRY,
    external: (specifier) => isPackage(specifier) && !isOurs(specifier),
    plugins: [
      dts({ respectExternal: true, compilerOptions }),
      {
        // Asked after that one, which keeps every module for what it says of a program's globals. The SDK says there what the
        // app's window has, and a reader of packs has no such window
        name: 'only-what-is-exported',
        options: (options) => ({ ...options, treeshake: { moduleSideEffects: false } }),
      },
    ],
    onwarn: ({ message }) => {
      throw new Error(message);
    },
  });
  await bundle.write({ file, format: 'es' });
}

/** Releases the example as its author would, from a repository of its own, into `folder` */
async function releaseExample(folder: string, scratch: string): Promise<void> {
  const pack = path.join(scratch, 'pack');
  for (const file of treePaths(REPO_ROOT).filter((each) => isUnder(each, EXAMPLE))) {
    const copy = path.join(pack, path.relative(EXAMPLE, file));
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, file), copy);
  }
  const author = ['-c', 'user.name=Example', '-c', 'user.email=example@example.com'];
  await run(pack, 'git', 'init', '--quiet', '--initial-branch=main', '--object-format=sha1');
  await run(pack, 'git', 'remote', 'add', 'origin', 'https://github.com/acme/e2e-fixture.git');
  await run(pack, 'git', 'add', '--all');
  await run(pack, 'git', ...author, 'commit', '--quiet', '--message=An example');

  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(pack, 'node_modules'), 'junction');
  const apack = path.join(REPO_ROOT, 'packages/tools/bin/apack.mjs');
  await run(pack, process.execPath, apack, 'pack', 'build', '--release');
  await run(pack, process.execPath, apack, 'pack', 'export', '--out', folder);
}

/** The commit all of this is of, or nothing where something of it is in no commit */
const commitOf = async (): Promise<string | undefined> =>
  (await run(REPO_ROOT, 'git', 'status', '--porcelain')) === '' ? run(REPO_ROOT, 'git', 'rev-parse', 'HEAD') : undefined;

async function main(): Promise<void> {
  const [into] = process.argv.slice(2);
  if (into === undefined) throw new Error('Usage: npm run pack-format:tarball -- <the folder it goes into>');
  using scratch = new DisposableStack();
  const temporary = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'pack-format-'));
  scratch.defer(() => fs.rmSync(temporary, { recursive: true, force: true, maxRetries: 5 }));

  const staged = path.join(temporary, 'package');
  const own = JSON.parse(fs.readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as Record<string, unknown> & {
    name: string;
    version: string;
    dependencies: Record<string, string>;
  };
  const { name, version, description, license, type, sideEffects } = own;
  const commit = await commitOf();
  const manifest = {
    name,
    version,
    description,
    license,
    type,
    sideEffects,
    repository: { type: 'git', url: 'git+https://github.com/spankyed/apack.git', directory: 'packages/pack-format' },
    // As npm writes it, for whoever has the file and wants to know what it was made of
    ...(commit !== undefined && { gitHead: commit }),
    exports: {
      '.': { types: './dist/index.d.ts', default: './dist/index.js' },
      './example/*': './example/*',
      './package.json': './package.json',
    },
    dependencies: Object.fromEntries(Object.entries(own.dependencies).filter(([dependency]) => !isOurs(dependency))),
  };
  const [module, declarations] = ['index.js', 'index.d.ts'].map((file) => path.join(staged, 'dist', file)) as [string, string];
  await Promise.all([bundleModule(module), bundleDeclarations(declarations), releaseExample(path.join(staged, 'example'), temporary)]);

  const imports = new BareImports(staged);
  await imports.fromModule(fs.readFileSync(module, 'utf8'), 'js', path.dirname(module), module);
  imports.fromDeclaration(fs.readFileSync(declarations, 'utf8'), declarations);
  imports.assertDeclared(manifest, 'packages/pack-format/package.json');

  fs.writeFileSync(path.join(staged, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.copyFileSync(path.join(PACKAGE, 'README.md'), path.join(staged, 'README.md'));
  fs.copyFileSync(path.join(REPO_ROOT, 'LICENSE'), path.join(staged, 'LICENSE'));

  // The name `npm pack` gives it, and the folder every package is in
  const file = path.join(into, `${name.replace('@', '').replace('/', '-')}-${version}.tgz`);
  fs.mkdirSync(into, { recursive: true });
  await tar.create({ gzip: true, file, cwd: temporary, portable: true, noMtime: true }, ['package']);
  console.log(`Packed ${file}, ${commit === undefined ? 'with changes that are in no commit' : `of ${commit}`}`);
}

await main();
