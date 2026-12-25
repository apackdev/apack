// A manifest lists what its package takes. What nothing takes is installed and updated for nobody, the packaged app may
// carry it, and one of our own has steps of `npm run chain` run again for changes that cannot matter to them. The lint rule
// `apack/imports` asks for the other half: that a manifest names the workspaces its code imports.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { SHARED_DEPS } from '@apackdev/host/build/shared-deps';
import { packageName } from '@apackdev/host/build/specifiers';
import { population } from '@apackdev/sdk/testing';
import { STARTED_FROM_DISK, WORKSPACES } from '../../../scripts/lib/steps.ts';
import { repoFiles } from './_support/repo-files.ts';

type Packages = Readonly<Record<string, string>>;

interface Manifest {
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Packages;
  readonly optionalDependencies?: Packages;
  readonly devDependencies?: Packages;
  readonly peerDependencies?: Packages;
}

/** A package as the lockfile has it: the programs it brings, and what it asks of whoever installs it */
interface Installed {
  readonly bin?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Packages;
}

/** A manifest by its folder, which is `.` for the repository's own, with the packages that the files under it name */
interface Listing {
  readonly dir: string;
  readonly manifest: Manifest;
  readonly named: ReadonlySet<string>;
}

/** What a package takes though no file of it names it, as `<folder> <package>`, by how it does */
const TAKEN_UNNAMED: Readonly<Record<string, readonly string[]>> = {
  'main starts it from its place on disk, and the packaged app carries it': STARTED_FROM_DISK.map((name) => `packages/main ${name}`),
  'the packaged app carries what this leads to': ['. @app/main', '. @app/server'],
  'loaded by `createRequire`': ['. app-builder-lib', 'packages/host @apackdev/terminal', 'packages/host @napi-rs/keyring'],
  // tsup leaves out of a bundle what the manifest names, and the packaged app carries it beside the bundle
  "the host's, which the server's bundle holds, and which loads it from there": [
    'packages/server @apackdev/terminal',
    'packages/server @napi-rs/keyring',
    'packages/server zod',
  ],
  // An install puts beside the bundle what its own manifest asks for, with the host's ranges. A checkout has the root's there
  "the host's, which the tools' bundle holds, and which finds an older one at the root": ['packages/tools ajv'],
  'the packaged app carries it for the packs, or fsevents, which it brings (`HOST_RESOLVED_BINARIES`)': [
    'packages/server @vscode/ripgrep',
    'packages/server chokidar',
  ],
  // From a release electron-builder finds it. Of a package that is linked it leaves out what is optional
  'for an app packaged with EARS from a checkout (`npm run deps:local`), whose msgpackr loads it': ['packages/server msgpackr-extract'],
};

const OURS = new Set([...WORKSPACES.values()].map(({ name }) => name));

const listed = ({ dependencies, optionalDependencies, devDependencies }: Manifest) =>
  Object.keys({ ...dependencies, ...optionalDependencies, ...devDependencies });

/**
 * What is listed and nothing takes, as `<folder> <package>`. A package takes what its files name, with the types of that;
 * what a script of it runs; and what another that it lists asks its installer for, as Vite does `sass` and ESLint `jiti`,
 * each of which loads that by itself. The repository's own manifest is for the files that stand in no package, and for what
 * a workspace names and doesn't list.
 */
function untaken(listings: readonly Listing[], installed: Readonly<Record<string, Installed>>): string[] {
  const listedNowhere = listings
    .filter(({ dir }) => dir !== '.')
    .flatMap(({ manifest, named }) => [...named].filter((name) => !listed(manifest).includes(name)));
  return listings.flatMap(({ dir, manifest, named }) => {
    const all = listed(manifest);
    const names = [...named, ...(dir === '.' ? listedNowhere : [])];
    const words = new Set(Object.values(manifest.scripts ?? {}).flatMap((script) => script.split(/[^\w.@/-]+/)));
    const asInstalled = (name: string) => installed[`${dir}/node_modules/${name}`] ?? installed[`node_modules/${name}`];
    const taken = new Set([
      ...names,
      ...names.map((name) => `@types/${name.replace(/^@(.+)\//, '$1__')}`),
      ...all.filter((name) => Object.keys(asInstalled(name)?.bin ?? {}).some((program) => words.has(program))),
      ...all.flatMap((name) => Object.keys(asInstalled(name)?.peerDependencies ?? {})),
    ]);
    // A peer from outside is asked of whoever installs the package. One of ours is asked for because the code imports it
    const peers = Object.keys(manifest.peerDependencies ?? {}).filter((name) => OURS.has(name));
    return [...all, ...peers].filter((name) => !taken.has(name)).map((name) => `${dir} ${name}`);
  });
}

/** The packages a file names: what code imports, and what a type check extends or brings in the types of */
function namedIn(file: string): string[] {
  const at = path.resolve(REPO_ROOT, file);
  if (/^tsconfig.*\.json$/.test(path.basename(file))) {
    const { config } = ts.readConfigFile(at, ts.sys.readFile) as {
      config?: { extends?: string | string[]; compilerOptions?: { types?: string[] } };
    };
    const types = config?.compilerOptions?.types ?? [];
    return [...[config?.extends ?? []].flat(), ...types, ...types.map((name) => `@types/${name}`)].map(packageName);
  }
  if (!/(?<!\.d)\.(?:[cm]?[jt]sx?|vue)$/.test(file)) return [];
  const text = fs.readFileSync(at, 'utf8');
  // Scanned and not parsed, which takes a tenth of the time for every file there is
  const code = file.endsWith('.vue') ? [...text.matchAll(/^<script\b.*?>$(.*?)^<\/script>$/gms)].map(([, script]) => script!) : [text];
  return code.flatMap((each) => ts.preProcessFile(each, true, true).importedFiles.map(({ fileName }) => packageName(fileName)));
}

/** The folder of the package a file stands in, and `.` for one that stands in none */
function packageOf(file: string): string {
  let dir = path.posix.dirname(file);
  while (dir !== '.' && !fs.existsSync(path.join(REPO_ROOT, dir, 'package.json'))) dir = path.posix.dirname(dir);
  return dir;
}

const readJson = <T>(file: string) => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')) as T;

it('a manifest lists nothing that its package does not take', () => {
  const files = Map.groupBy(repoFiles(), packageOf);
  // The window's build makes a module of each of these for the packs to share, and its own code may import none of them
  const served = Object.keys(SHARED_DEPS).map(packageName);
  const listings = ['.', ...[...WORKSPACES.keys()].map((dir) => `packages/${dir}`)].map((dir) => ({
    dir,
    manifest: readJson<Manifest>(path.join(dir, 'package.json')),
    named: new Set([
      ...population(`files of ${dir}`, files.get(dir) ?? []).flatMap(namedIn),
      ...(dir === 'packages/renderer' ? served : []),
    ]),
  }));
  const found = untaken(listings, readJson<{ packages: Record<string, Installed> }>('package-lock.json').packages);
  const unnamed = Object.values(TAKEN_UNNAMED).flat();
  expect(
    found.filter((each) => !unnamed.includes(each)),
    'take it out of the manifest, or say in TAKEN_UNNAMED how it is taken',
  ).toEqual([]);
  expect(
    unnamed.filter((each) => !found.includes(each)),
    'needs no exception',
  ).toEqual([]);
});

describe('a package that is listed', () => {
  const installed = {
    'node_modules/kit': { bin: { 'kit-build': 'cli.js' } },
    'node_modules/other': { peerDependencies: { asked: '*' } },
  };
  /** What is left over in a workspace whose files name `other` */
  const left = (manifest: Manifest, ...named: string[]) =>
    untaken([{ dir: 'packages/demo', manifest, named: new Set(['other', ...named]) }], installed);

  it('is found where nothing takes it, in each field, and among the peers when it is ours', () => {
    for (const field of ['dependencies', 'optionalDependencies', 'devDependencies'])
      expect(left({ [field]: { kit: '1', other: '1' } }), field).toEqual(['packages/demo kit']);
    expect(left({ peerDependencies: { '@apackdev/sdk': '1', 'kit': '1' } })).toEqual(['packages/demo @apackdev/sdk']);
  });

  it('is taken by a file, a script, the types of what a file names, or another that asks for it', () => {
    expect(left({ dependencies: { kit: '1' } }, 'kit')).toEqual([]);
    expect(left({ dependencies: { kit: '1' }, scripts: { build: 'kit-build --all' } })).toEqual([]);
    expect(left({ devDependencies: { '@types/other': '1' } })).toEqual([]);
    expect(left({ dependencies: { asked: '1', other: '1' } })).toEqual([]);
  });

  it("is the repository's to list where a workspace names it and does not list it", () => {
    const root = { dir: '.', manifest: { devDependencies: { other: '1' } }, named: new Set<string>() };
    const demo = (dependencies: Packages) => ({ dir: 'packages/demo', manifest: { dependencies }, named: new Set(['other']) });
    expect(untaken([root, demo({})], installed)).toEqual([]);
    expect(untaken([root, demo({ other: '1' })], installed)).toEqual(['. other']);
  });

  it.each([
    ['code.ts', "export const part = () => import('kit/part');", ['kit']],
    ['Part.vue', "<template>It's</template>\n<script setup lang=\"ts\">\nimport 'kit';\n</script>\n", ['kit']],
    ['tsconfig.json', '{ "extends": "kit/tsconfig.json" }', ['kit']],
    ['tsconfig.specs.json', '{ "compilerOptions": { "types": ["kit/globals"] } }', ['kit', '@types/kit']],
    ['notes.md', "import 'kit';", []],
  ])('is named by %s: %j', (name, text, expected) => {
    using temporary = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'unused-dependencies-'));
    const file = path.join(temporary.path, name);
    fs.writeFileSync(file, text);
    expect(namedIn(file)).toEqual(expected);
  });
});
