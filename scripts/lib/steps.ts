// What `npm run chain` runs: every build and check of the repository, with what each reads and builds.
//
// Most of it is read from the workspaces themselves, so one that is added, renamed or joined to another needs no edit
// here: a workspace with a `typecheck` script gets a step that runs it, one with a `vitest.config.ts` a step for its
// specs, and what either reads is its own files and the source of the workspaces its manifest names. What a step reads
// besides is named here.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { isPackInputPath } from '@apackdev/host/build/pack-inputs';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { APP_WORKSPACES } from '../../build/build-metadata.ts';
import { Refusal } from './run-steps.ts';
import { isUnder, type Step } from './runner.ts';

interface Manifest {
  readonly name: string;
  readonly main?: string;
  readonly bin?: Readonly<Record<string, string>>;
  readonly exports?: Readonly<Record<string, unknown>>;
  readonly files?: readonly string[];
  readonly scripts?: Readonly<Record<string, string>>;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

/** The directories in `dir` that hold a package, by name */
const packagesIn = (dir: string) =>
  fs.readdirSync(path.join(REPO_ROOT, dir)).filter((name) => fs.existsSync(path.join(REPO_ROOT, dir, name, 'package.json')));

/** Every workspace, by its directory under `packages/` */
export const WORKSPACES: ReadonlyMap<string, Manifest> = new Map(
  packagesIn('packages').map((dir) => [
    dir,
    JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'packages', dir, 'package.json'), 'utf8')) as Manifest,
  ]),
);

const dirOf = new Map([...WORKSPACES].map(([dir, manifest]) => [manifest.name, dir]));
const MANIFESTS = [...WORKSPACES.keys()].map((dir) => `packages/${dir}/package.json`);

/** The pack the app ships */
const PACK = 'default-setup';

/** What Electron's main process starts from its place on disk, and imports nothing of */
export const STARTED_FROM_DISK = ['@app/server', '@app/renderer', '@apackdev/tools'];

/** The packages a workspace's manifest names, but for what it only starts. As it is published, less what only its specs import */
export function namesOf(manifest: Manifest, published = false): string[] {
  const { name, dependencies, devDependencies, peerDependencies, optionalDependencies } = manifest;
  return Object.keys({ ...dependencies, ...peerDependencies, ...optionalDependencies, ...(published ? {} : devDependencies) }).filter(
    (dependency) => name !== '@app/main' || !STARTED_FROM_DISK.includes(dependency),
  );
}

/** The workspaces `dir` imports, and what they import in turn. The pack imports builds, which have that in them */
function importedBy(dir: string, published = false, seen = new Set([dir])): string[] {
  return namesOf(WORKSPACES.get(dir)!, published).flatMap((dependency) => {
    const imported = dirOf.get(dependency);
    if (imported === undefined || seen.has(imported)) return [];
    seen.add(imported);
    return [imported, ...(dir === PACK ? [] : importedBy(imported, published, seen))];
  });
}

/** What every tool here is: the installed packages, by the lockfile that pins them, and what all configurations extend */
const TOOLS = ['package-lock.json', 'package.json', 'tsconfig.base.json', 'tsconfig.node.json', 'tsconfig.dom.json'];

/** What a workspace takes by its path in the repository, where its manifest cannot say so */
const BY_PATH: Record<string, readonly string[]> = {
  // The window's bridge records what its build inlined as the others do, and may not name the host otherwise
  ...Object.fromEntries(
    APP_WORKSPACES.map((dir) => [
      dir,
      ['build/build-metadata.ts', 'types', ...['package.json', 'src/build/bundled-packages.ts'].map((file) => `packages/host/${file}`)],
    ]),
  ),
  // The generated doors that the SDK's type tests are written over, which it holds to what the generator writes
  'tools': ['packages/sdk/tests/generated/mini'],
  'internal-repo-checks': [
    'scripts',
    'build',
    'types',
    'eslint.config.ts',
    'playwright.config.ts',
    'packages/tools/src',
    'packages/tools/tsconfig.json',
    'packages/tools/dist',
    // The theme that says which classes there are, for the lint rules in `scripts/lint`
    'packages/ui/src/tailwind-preset.ts',
    'packages/ui/tsconfig.json',
  ],
};

/** The directory that holds all of `files`, which is what an import of any of them can read */
const around = (files: readonly string[]) =>
  files
    .map((file) => path.posix.dirname(file))
    .reduce((dir, other) => {
      while (!isUnder(other, dir)) dir = path.posix.dirname(dir);
      return dir;
    });

/**
 * What an import of a workspace reads: what its `exports` name, and how that is compiled. Of source beside a build a
 * pack takes the build. Others take the source, and with it a bundle, which is no build of that source: it is a package
 * (`dist/package`), with a manifest of its own
 */
function exportedBy(dir: string, toPack: boolean): string[] {
  const { exports, main } = WORKSPACES.get(dir)!;
  // A path that a colon follows is the name of an export, and not where it is
  const named = [...JSON.stringify(exports ?? main ?? '').matchAll(/"\.\/([^"]+)"(?!:)/g)].map(([, file]) => file!);
  const compiledAs = ['package.json', 'tsconfig.json'].filter((name) => fs.existsSync(path.join(REPO_ROOT, 'packages', dir, name)));
  const files = [...compiledAs, ...named.filter((file) => !file.includes('/'))];
  if (named.some((file) => file.startsWith('dist/package/'))) files.push('dist/package/package.json');
  const folders = Map.groupBy(
    named.filter((file) => file.includes('/')),
    (file) => file.split('/')[0]!,
  );
  const built = folders.get('dist') ?? [];
  if (toPack && built.length > 0) folders.delete('src');
  else if (folders.has('src') && built.some((file) => !file.startsWith('dist/package/'))) folders.delete('dist');
  return [...files, ...[...folders.values()].map(around)].map((name) => `packages/${dir}/${name}`);
}

/** A workspace's own files, and what it imports */
const compiled = (dir: string, published = false) => [
  `packages/${dir}`,
  ...importedBy(dir, published).flatMap((imported) => exportedBy(imported, dir === PACK)),
  ...(BY_PATH[dir] ?? []),
];

/** What an install of the published packages has: of each its manifest and the files that names, which its build writes into `dist` */
const PUBLISHED = [...WORKSPACES].flatMap(([dir, { files = [], scripts }]) =>
  scripts?.['build:package'] ? ['package.json', ...files].map((name) => `packages/${dir}/${name}`) : [],
);

const COMMAND = [...WORKSPACES].find(([, { bin }]) => bin?.apack)![0];
/**
 * What a step reads that runs `apack`: the packages as a pack installs them. In a checkout the command runs its own
 * source, and its build, which is all of that source without what changes nothing, says when it is another
 */
const ofCommand = {
  inputs: [...TOOLS, ...PUBLISHED],
  sourcesOfInputs: [
    ...['src', 'tsconfig.json'].map((name) => `packages/${COMMAND}/${name}`),
    ...importedBy(COMMAND, true).flatMap((imported) => exportedBy(imported, false)),
  ],
};

/** What the repository's scripts and the end-to-end specs import by name, which have no manifest that says so */
const LIBRARIES = [...WORKSPACES].filter(([, { name }]) => name.startsWith('@apackdev/')).flatMap(([dir]) => exportedBy(dir, false));

const PACK_DIR = `packages/${PACK}`;
/** What is generated into the shipped pack's source, and what is built of the whole */
const GENERATED = `${PACK_DIR}/src/__generated__`;
const BUILT_PACK = `${PACK_DIR}/dist`;
/** What it was built of, the packages too. The app leaves it behind, and only an archive is refused over it */
const RECEIPT = `${BUILT_PACK}/build-receipt.json`;
/** Of the shipped pack's folder, what it is made of and what is built of that: not its specs, nor what tools write there */
const isOfPack = (file: string) =>
  !isUnder(file, PACK_DIR) || isUnder(file, GENERATED) || isUnder(file, BUILT_PACK) || isPackInputPath(file.slice(PACK_DIR.length + 1));
const FIXTURE_PACKS = packagesIn('tests/packs').map((name) => `tests/packs/${name}`);
/** Which steps there are follows from these, so whoever asks about the steps reads them */
const EVERY_MANIFEST = [...MANIFESTS, ...FIXTURE_PACKS.map((pack) => `${pack}/package.json`)];

/** Guides for whoever works on the code: nothing runs differently for one, so a step reads only one that it names itself */
const isGuide = (file: string) => /(^|\/)CLAUDE\.md$|^(packages\/[^/]+\/)?[^/]+\.md$/.test(file);
const withoutGuides = (step: Step): Step => ({
  ...step,
  reads: (file) => (!isGuide(file) || step.inputs.includes(file)) && (step.reads?.(file) ?? true),
});

const isCompiled = (file: string) => /\.([cm]?[jt]s|tsx|vue|json)$/.test(file);
const isShipped = (file: string) => !/^packages\/[^/]+\/(tests|drive)\//.test(file);
const isDocument = (file: string) => file.startsWith('docs/') || file.endsWith('.md');

const cores = os.availableParallelism();

/** What starts every suite and sets it up, each by its path */
const SUITE_SETUP = [
  'scripts/with-source.mjs',
  'scripts/lib/host-suite.ts',
  'packages/host/src/build/node-options.js',
  'packages/tools/src/testing',
  'packages/tools/tsconfig.json',
  'packages/sdk/src/progress.ts',
  'packages/sdk/tsconfig.json',
];

/** All that a workspace's files may import by path */
export const takenBy = (dir: string): string[] => [...TOOLS, ...SUITE_SETUP, ...compiled(dir)];

/**
 * The vitest configurations of each workspace, with the half of its specs that each runs: `vitest.config.ts` those that
 * start nothing, and `vitest.<half>.config.ts` the others. The pack's one runs two: the specs that render are a half too
 */
const CONFIGURATIONS = [...WORKSPACES.keys()].flatMap((dir) =>
  fs.readdirSync(path.join(REPO_ROOT, 'packages', dir)).flatMap((config) => {
    const named = /^vitest\.(?:(\w+)\.)?config\.ts$/.exec(config);
    const halves = dir === PACK ? ['unit', 'frontend'] : [named?.[1] ?? 'unit'];
    return named ? halves.map((half) => ({ dir, config, half })) : [];
  }),
);
/** What a vitest over all suites that resolve source loads: the root's configurations and each suite's, the window's with its build's */
const HOST_CONFIGURATIONS = [
  'vitest.config.ts',
  'vitest.integration.config.ts',
  ...CONFIGURATIONS.filter(({ dir }) => dir !== PACK).map(({ dir, config }) => `packages/${dir}/${config}`),
  ...['vite.config.ts', 'content-security-policy.ts', 'scripts'].map((name) => `packages/renderer/${name}`),
];

/** What a suite's specs read from disk besides what they import */
const ALSO_READS: Record<string, readonly string[]> = {
  // An app started from source asks each package for its source, the kit too
  'test:unit:server': [BUILT_PACK, `${PACK_DIR}/pack.ts`, 'packages/ui/package.json'],
  // Every module of the kit is one that a pack's frontend can share with the window
  'test:unit:host': ['packages/ui/package.json'],
  // What finds the packages to build, and the check of what the packaged app carries, which it starts
  'test:unit:tools': [...MANIFESTS, 'build/prod'],
  // A build asks which workspaces are packs, and the root of a checkout is told from a pack in it
  'test:integration:tools': [...MANIFESTS, 'tests/packs/external-pack/pack.ts'],
  // An archive is only made of a build that is current, so what it was built of is read too
  'test:shipped:tools': [PACK_DIR, BUILT_PACK],
  // The window's dev server, with the frontends of the shipped pack and of one that is no workspace
  'test:integration:renderer': [PACK_DIR, GENERATED, 'tests/packs/external-pack', 'tests/packs/external-pack/src/__generated__'],
  // `npm run spec`, asked about files of this repository: it looks for the specs here that import one
  // And what `npm run pack-format:tarball` packs besides the package's code
  'test:integration:internal-repo-checks': [
    ...EVERY_MANIFEST,
    ...HOST_CONFIGURATIONS,
    'packages/internal-repo-checks/tests',
    'tests/packs/external-pack',
    'packages/pack-format/README.md',
    'LICENSE',
  ],
  'test:unit:internal-repo-checks': [
    ...EVERY_MANIFEST,
    // What the linters hold the code to, with the stylesheets that say which colours there are
    'eslint.config.ts',
    '.oxlintrc.type-aware.json',
    'packages/ui/src/tokens.css',
    'packages/ui/src/components/tiptap/tiptap-theme.css',
    'packages/renderer/src/style.css',
    // What the packaged app is made with
    'electron-builder.mjs',
  ],
};

const typechecks: Step[] = [...WORKSPACES].flatMap(([dir, { scripts }]) =>
  scripts?.typecheck
    ? {
        name: `typecheck:${dir}`,
        run: scripts.typecheck,
        cwd: `packages/${dir}`,
        inputs: [...TOOLS, ...compiled(dir), ...(dir === PACK ? [GENERATED] : [])],
        reads: isCompiled,
      }
    : [],
);

/** Specs that one vitest runs */
export interface Suite {
  readonly step: Step;
  /** Its workspace's directory from the repository's root, the configuration in it, and what vitest calls it */
  readonly cwd: string;
  readonly config: string;
  readonly project: string;
  /** `unit` for the specs that start nothing, and otherwise what their file names say, such as `integration` */
  readonly half: string;
  /** Whether it resolves the published packages, as a pack's does, rather than their source */
  readonly ofPack: boolean;
  /** What decides a result of its specs without any of them importing it */
  readonly besides: readonly string[];
}

/**
 * The suites. A half that builds a pack, installs one or starts a process stops at the first failure. The `tree` half asks
 * what holds of the whole repository, as the lint does, so it reads every file but the documentation and says all that it
 * finds. The others read only their own specs. Those of the pack that don't render are given an empty component for every
 * `.vue` file, so they read none
 */
export const SUITES: readonly Suite[] = CONFIGURATIONS.map(({ dir, config, half }) => {
  const { name: workspace, scripts } = WORKSPACES.get(dir)!;
  const ofPack = dir === PACK;
  const ofTree = half === 'tree';
  const project = ofPack ? `${workspace}:${half === 'unit' ? 'backend' : half}` : workspace;
  const name = ofTree ? 'check:tree' : ofPack ? project.replace('@app/', 'test:unit:') : `test:${half}:${dir}`;
  const cwd = `packages/${dir}`;
  // A pack's is set up by what it imports. Another takes the packages as built where it has them built before it
  const setUpBy = [...SUITE_SETUP, ...(scripts?.pretest?.includes('ensure-packages-built') ? PUBLISHED : [])];
  const besides = [...TOOLS, ...(ofPack ? [GENERATED] : setUpBy), ...(ALSO_READS[name] ?? [])];
  const startsProcesses = half === 'integration' || half === 'shipped';
  const run = `vitest run --config ${config}${ofPack ? ` --project ${project}` : ''}${startsProcesses ? ' --bail=1' : ''}`;
  const isOther = (file: string) =>
    (file === RECEIPT && half !== 'shipped')
    || (file.endsWith('.spec.ts') && suiteOf(file)?.step.name !== name && !besides.some((input) => isUnder(file, input)));
  const step = withoutGuides({
    name,
    run: ofPack ? run : `node ../../scripts/with-source.mjs ${run}`,
    cwd,
    ...(ofTree
      ? { inputs: ['.', ...besides], reads: (file: string) => !file.startsWith('docs/') }
      : {
          inputs: [...besides, ...compiled(dir)],
          reads: (file: string) => !isOther(file) && (ofPack ? half === 'frontend' || !file.endsWith('.vue') : isOfPack(file)),
        }),
    cores: startsProcesses || ofTree ? Math.ceil(cores / 2) : cores - 1,
    coresOption: '--maxWorkers',
  });
  return { step, cwd, config, project, half, ofPack, besides };
});

/** The suite a spec is in, by the half its name says. None for the app's own specs and the fixture packs' */
export function suiteOf(spec: string): Suite | undefined {
  const inWorkspace = SUITES.filter(({ cwd }) => isUnder(spec, cwd));
  return inWorkspace.find(({ half }) => spec.endsWith(`.${half}.spec.ts`)) ?? inWorkspace.find(({ half }) => half === 'unit');
}

const EVERY_SOURCE = { inputs: ['.'], reads: (file: string) => !isDocument(file) };

/** A workspace's `<name>:check` scripts: each derives a file that is committed, and compares. One that runs specs is in their step */
const recordedFiles: Step[] = [...WORKSPACES].flatMap(([dir, { scripts }]) =>
  Object.entries(scripts ?? {})
    .filter(([name, run]) => name.endsWith(':check') && !run.startsWith('npm test'))
    .map(([name, run]) => ({
      name,
      run,
      cwd: `packages/${dir}`,
      inputs: [...TOOLS, ...compiled(dir)],
    })),
);

/** The app's four programs, each bundled from source. No pack is compiled into any of them */
export const PROGRAMS: readonly Step[] = APP_WORKSPACES.map((dir) =>
  withoutGuides({
    name: `build:${dir}`,
    run: WORKSPACES.get(dir)!.scripts!.build!,
    cwd: `packages/${dir}`,
    inputs: [...TOOLS, ...compiled(dir), 'resources', 'scripts/with-source.mjs'],
    reads: isShipped,
    outputs: [`packages/${dir}/dist`],
    cores: 2,
  }),
);

/** What an end-to-end run starts: the built app with the pack it ships, driven through the published packages */
const APP = [...PROGRAMS.flatMap((program) => program.outputs!), BUILT_PACK, ...PUBLISHED, 'packages/entry-point.mjs'];

/** What the shipped pack is compiled from */
const shippedPack = { ...ofCommand, cwd: PACK_DIR, inputs: [...ofCommand.inputs, PACK_DIR], reads: isOfPack };

/** The scripts that build the packages, and what they take of the host */
const PACKAGE_BUILDERS = [
  ...['build-package.ts', 'build-ui-package.ts', 'bundle-package.ts', 'lib/published-imports.ts', 'lib/external-packages.mjs'].map(
    (file) => `scripts/${file}`,
  ),
  ...['package.json', 'src/build', 'src/replace-dir.ts'].map((file) => `packages/host/${file}`),
];

/** The published packages, each built from its own source and that of those it is made with, so none waits for another */
const packages = [...WORKSPACES].flatMap(([dir, { scripts }]): Step[] =>
  scripts?.['build:package']
    ? [
        {
          name: `package:${dir}`,
          run: scripts['build:package'],
          cwd: `packages/${dir}`,
          inputs: [...TOOLS, ...compiled(dir, true), ...PACKAGE_BUILDERS],
          reads: isShipped,
          outputs: [`packages/${dir}/dist`],
        },
      ]
    : [],
);

const builds: Step[] = [
  ...packages,
  // Apart from the build, so that a type check waits for no bundler
  { ...shippedPack, name: `generate:${PACK}`, run: 'apack pack build --codegen', outputs: [GENERATED] },
  {
    ...shippedPack,
    name: `build:${PACK}`,
    run: 'apack pack build',
    inputs: [...shippedPack.inputs, GENERATED],
    outputs: [BUILT_PACK],
    cores: 2,
  },
  {
    name: 'test:external-pack:contract',
    run: 'bash tests/acceptance/external-pack/test-external-pack-contract.sh',
    ...ofCommand,
    inputs: [...ofCommand.inputs, 'tests/packs', 'tests/acceptance'],
    outputs: FIXTURE_PACKS.flatMap((pack) => [`${pack}/dist`, `${pack}/src/__generated__`]),
    cores: 2,
    coresOption: '--maxWorkers',
  },
];

const checks: Step[] = [
  ...typechecks,
  {
    name: 'typecheck:scripts',
    run: 'tsc -p scripts',
    inputs: [
      ...TOOLS,
      'scripts',
      'build',
      'types',
      ...LIBRARIES,
      'packages/tools/src',
      'packages/ui/scripts',
      ...HOST_CONFIGURATIONS,
      // What says that each of those is a module
      ...MANIFESTS,
    ],
    reads: isCompiled,
  },
  {
    name: 'typecheck:tests',
    run: 'tsc -p tests',
    inputs: [
      ...TOOLS,
      'tests',
      'drive/look.ts',
      'drive/look',
      'playwright.config.ts',
      ...LIBRARIES,
      'packages/host/tests',
      `${PACK_DIR}/tests/_support`,
    ],
    reads: isCompiled,
  },
  { name: 'lint:check', run: 'npm run lint:check', ...EVERY_SOURCE, cores: 2 },
  { name: 'format:check', run: 'npm run format:check', ...EVERY_SOURCE, cores: 2 },
  ...recordedFiles,
  // Its types say what holds of the pack's state machines, which its build doesn't look at, and the rules hold for its specs
  { ...shippedPack, name: `check:${PACK}`, run: 'apack pack validate', inputs: [...shippedPack.inputs, GENERATED], reads: undefined },
  {
    name: 'test:e2e',
    run: 'node scripts/with-source.mjs playwright test',
    inputs: [
      ...TOOLS,
      'tests/e2e',
      'playwright.config.ts',
      // The agents that a chat is tested with
      ...['fake-agents', 'agent-programs.ts', 'programs.ts'].map((name) => `${PACK_DIR}/tests/_support/${name}`),
      ...APP,
    ],
    leaves: ['.apack/tests/results'],
    cores,
    sealed: false,
  },
  {
    name: 'test:external-pack:app',
    run: 'bash tests/acceptance/external-pack/test-external-pack-app.sh',
    inputs: [...TOOLS, 'tests/packs', 'tests/acceptance', ...FIXTURE_PACKS.map((pack) => `${pack}/dist`), ...APP],
    leaves: FIXTURE_PACKS.map((pack) => `${pack}/.apack/tests/results`),
    cores,
    sealed: false,
  },
];

/** Of steps that are ready together, the first here starts first */
export const STEPS: readonly Step[] = [
  ...builds.map(withoutGuides),
  ...PROGRAMS,
  ...SUITES.map((suite) => suite.step),
  ...checks.map(withoutGuides),
  // Documents too, which nothing else reads, and every other file: one that moves can be what a document leads to
  { name: 'check:links', run: 'node scripts/check-links.ts', inputs: ['.'] },
  { name: 'check:words', run: 'node scripts/check-words.ts', inputs: ['.'] },
];

/** The steps `--only` names, each rule applied to what those before it chose */
export function stepsNamed(only: string): Step[] {
  const rules = only.split(',').map((rule) => rule.trim());
  const chosen = new Set<Step>(rules[0]!.startsWith('!') ? STEPS : []);
  for (const rule of rules) {
    const name = new RegExp(`^${rule.replace(/^!/, '').replaceAll('*', '.*')}$`);
    const matched = STEPS.filter((step) => name.test(step.name));
    if (matched.length === 0) throw new Refusal(`No step is called ${rule}. Steps: ${STEPS.map((step) => step.name).join(', ')}`);
    for (const step of matched) {
      if (rule.startsWith('!')) chosen.delete(step);
      else chosen.add(step);
    }
  }
  return STEPS.filter((step) => chosen.has(step));
}
