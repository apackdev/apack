// `apack pack init`: a new pack in a folder of its own, with a feature that has a page, an example of content, and every
// test setup a pack uses. In the folder of a pack that has none, those test setups alone.
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';
import { spawnSync } from 'node:child_process';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { renderTemplate } from '../templates.ts';
import { checkoutFor } from '../build/checkout-packages.ts';
import { cliVersion, findPackRootOrNone, sdkVersion } from '../utils.ts';
import { entityOf, isFreeName, writeFeature } from './add/feature-files.ts';
import { toCamelCase, toLabel, validateName } from './add/write.ts';

const HELP = `
Usage: apack pack init [name]

Writes a pack to ./<name>/: a feature with a page, an example of content, unit tests on the pack's own runtime, a
Playwright suite that runs in the app, and a GitHub workflow that checks it. Asks for the name when none is given.

In the folder of a pack, and without a name, it writes the test setup that pack lacks and leaves what is there.
`.trim();

const EXAMPLE_CONTENT_TEMPLATE = `---
title: Hello
---
Written from src/content/examples/hello.md, as content.examples in ${PACK_FILE} says. Change either and build again.
`;

/**
 * The tsconfig `apack pack init` scaffolds, as an object so the test packs can build on it. A test pack that
 * compiles a narrower file set than a real one hides whole classes of bug, such as a dangling import in generated code.
 */
export const PACK_TSCONFIG = {
  compilerOptions: {
    target: 'ES2024',
    module: 'esnext',
    moduleResolution: 'bundler',
    strict: true,
    esModuleInterop: true,
    skipLibCheck: true,
    noEmit: true,
    types: ['node'],
    // A pack typechecks the @apackdev packages' published declarations, which is what apack pack build
    // compiles it against. Their declarations name .ts files.
    allowImportingTsExtensions: true,
    // Mirrors package.json "imports": TypeScript doesn't add extensions to subpath import targets
    paths: {
      '#generated/*': ['./src/__generated__/*'],
    },
  },
  include: [PACK_FILE, 'src/**/*.ts', 'src/**/*.vue', 'tests/**/*.ts'],
};

/**
 * The Playwright version @apackdev/tools/testing is tested with, exactly, and the repo's own: a range takes whatever was
 * published last, which can be a release whose other half isn't on the registry yet, and is a version nothing here has
 * run against
 */
export const PLAYWRIGHT_VERSION = '1.55.1';

/**
 * What a pack's files import beside the apack packages, the generated ones included, in the ranges the SDK has. npm puts
 * these beside the SDK by itself, and pnpm doesn't
 */
export const IMPORTED_PACKAGES = { '@apackdev/state': '0.1.0', 'lucide-vue-next': '^0.503.0', 'vue': '^3.5.18' };

/** The files vitest loads its config from, in the order it looks for them */
export const VITEST_CONFIG_FILES = ['vitest.config', 'vite.config'].flatMap((name) =>
  ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs'].map((ext) => `${name}.${ext}`),
);

/** The @apackdev range a pack declares: the packages this CLI is released with, at the same version */
const sdkRange = () => `^${sdkVersion() ?? cliVersion()}`;

/** What a pack's tests of one kind run on */
interface TestSetup {
  readonly files: Record<string, string>;
  /** The packages those files need, for the pack's devDependencies */
  readonly packages: Record<string, string>;
}

/** Vitest on the pack's own runtime */
const unitTestSetup = (): TestSetup => ({
  files: { 'vitest.config.ts': renderTemplate('pack/vitest.config.ts'), 'tests/setup.ts': renderTemplate('pack/tests/setup.ts') },
  packages: { '@apackdev/tools': sdkRange(), 'vitest': '^4.1.12' },
});

/** Playwright in the app, with the unit tests' setup */
const wholeTestSetup = (): TestSetup => ({
  files: {
    ...unitTestSetup().files,
    'playwright.config.ts': renderTemplate('pack/playwright.config.ts'),
    'tests/e2e/smoke.spec.ts': renderTemplate('pack/tests/e2e/smoke.spec.ts'),
  },
  packages: {
    ...unitTestSetup().packages,
    '@playwright/test': PLAYWRIGHT_VERSION,
    // `apack pack drive --eval` attaches with this one's `connectOverCDP`, which npm hoists and pnpm doesn't
    'playwright-core': PLAYWRIGHT_VERSION,
  },
});

const packageJson = (name: string) => ({
  name: `@apack-pack/${name}`,
  version: '0.1.0',
  private: true,
  type: 'module',
  imports: {
    '#generated/*': './src/__generated__/*',
  },
  scripts: {
    'prepare': 'apack pack build --codegen',
    'build': 'apack pack build',
    'validate': 'apack pack validate',
    'dev': 'apack pack dev',
    'test': 'vitest run',
    'test:app': 'apack pack test',
    // `tsc` reads no .vue file, so a slip in a page would only show in an editor
    'typecheck': 'vue-tsc --noEmit',
  },
  dependencies: {
    '@apackdev/sdk': sdkRange(),
    // What pages are made of. The app has its own copy, and a build takes that one
    '@apackdev/ui': sdkRange(),
    ...IMPORTED_PACKAGES,
  },
  devDependencies: {
    // The scaffold's tsconfig uses Node types
    '@types/node': '^24.12.0',
    'typescript': '^5.8.3',
    'vue-tsc': '^3.0.4',
    // With @apackdev/tools, pinned per project: a global, Homebrew or app-bundled `apack` hands off to this one
    ...wholeTestSetup().packages,
  },
});

// Not a file under `templates/` (`src/templates.ts` has the list and the reasons): electron-builder strips every `.d.ts`
// from the packaged app, so the CLI the app installs would be without it.
const ENV_DTS_TEMPLATE = `// The pack's \`typecheck\` is vue-tsc, which reads what is in each component. To a plain TypeScript, which can't read .vue
// files, one is a component whose props it doesn't know.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}
`;

const GITIGNORE_TEMPLATE = `node_modules/
dist/
.apack/
src/__generated__/
*.tgz
`;

/**
 * The first npm that installs the scaffold's vitest: every npm 10 release crashes resolving vitest 4.1's optional peer
 * dependencies ("Cannot read properties of null (reading 'edgesOut')") before it reports anything else
 */
const NPM_FLOOR = 11;

/** The command to run before `npm install` when the npm on PATH is older than NPM_FLOOR; undefined when it isn't or doesn't answer */
export function npmUpgradeStep(): string | undefined {
  // npm is a shell script on Windows, which spawn cannot launch without one
  const windows = process.platform === 'win32';
  const { stdout } = spawnSync(windows ? 'npm.cmd' : 'npm', ['--version'], { encoding: 'utf-8', shell: windows });
  const version = (stdout ?? '').trim();
  return Number.parseInt(version, 10) < NPM_FLOOR
    ? `npm install -g npm@${NPM_FLOOR}   # npm ${version} can't install vitest 4.1`
    : undefined;
}

async function prompt(question: string, defaultValue: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve, reject) => {
    // The reader re-emits its input's errors on its own, and one with no listener throws rather than rejecting
    rl.once('error', (error) => {
      rl.close();
      reject(error);
    });
    rl.question(`${question} (${defaultValue}): `, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue);
    });
  });
}

const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

function writeFiles(root: string, files: Record<string, string>): void {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
}

/** Gives the pack at `root` what it lacks of a test setup, the files and the packages, and answers whether that was anything */
function addTestSetup(root: string, setup: TestSetup): boolean {
  const has = (file: string) => fs.existsSync(path.join(root, file));
  const vitestConfig = VITEST_CONFIG_FILES.find(has);
  const lacking = Object.entries(setup.files).filter(([file]) => !has(file) && !(file === 'vitest.config.ts' && vitestConfig));
  writeFiles(root, Object.fromEntries(lacking));
  for (const [file] of lacking) console.log(`Wrote ${file}`);
  if (vitestConfig && lacking.some(([file]) => file === 'tests/setup.ts')) {
    console.log(
      `  ${vitestConfig} is the pack's own: what definePackTestConfig (@apackdev/tools/testing/vitest) sets has to be in it, and`,
    );
    console.log(`  ./tests/setup.ts among its setupFiles.`);
  }

  const packageFile = path.join(root, 'package.json');
  const declared = JSON.parse(fs.readFileSync(packageFile, 'utf-8')) as Record<'dependencies' | 'devDependencies', Record<string, string>>;
  const missing = Object.entries(setup.packages).filter(([name]) => !declared.dependencies?.[name] && !declared.devDependencies?.[name]);
  if (missing.length > 0) {
    writeFiles(root, {
      'package.json': json({ ...declared, devDependencies: { ...declared.devDependencies, ...Object.fromEntries(missing) } }),
    });
    console.log(`Added ${missing.map(([name]) => name).join(', ')} to devDependencies. Run: npm install`);
    const upgrade = npmUpgradeStep();
    if (upgrade) console.log(`  First: ${upgrade}`);
  }
  return lacking.length + missing.length > 0;
}

/** For what is about to write a unit test: gives a pack that has none the setup such a test runs on */
export function ensureUnitTestSetup(root: string): void {
  if (!fs.existsSync(path.join(root, 'tests', 'setup.ts'))) addTestSetup(root, unitTestSetup());
}

export async function init(args: string[]) {
  if (args.includes('--help')) {
    console.log(HELP);
    return;
  }
  const existing = args.length === 0 ? findPackRootOrNone(process.cwd()) : undefined;
  if (existing) {
    if (!addTestSetup(existing, wholeTestSetup())) console.log('This pack has its test setup. Give a name to write a new pack.');
    return;
  }
  const name = args[0] || (await prompt('Pack name', 'my-pack'));
  validateName(name, 'Pack');
  const dir = path.resolve(name);
  if (fs.existsSync(dir)) throw new Error(`Directory "${name}" already exists`);

  // Its first feature goes by the pack's name, unless code can't
  const named = toCamelCase(name);
  const feature = isFreeName(named) ? named : 'main';
  const ENTITY = entityOf(feature);
  writeFiles(dir, {
    'package.json': json(packageJson(name)),
    'tsconfig.json': json(PACK_TSCONFIG),
    '.gitignore': GITIGNORE_TEMPLATE,
    // What `init` prints below scrolls away; this is what the author reads in six months
    'README.md': renderTemplate('pack/README.md', { NAME: name }),
    '.github/workflows/ci.yml': renderTemplate('pack/github/workflows/ci.yml'),
    [PACK_FILE]: renderTemplate('pack/pack.ts', { NAME: name, LABEL: toLabel(name), ENTITY }),
    'src/content/examples/hello.md': EXAMPLE_CONTENT_TEMPLATE,
    'src/env.d.ts': ENV_DTS_TEMPLATE,
    ...wholeTestSetup().files,
    'tests/content.spec.ts': renderTemplate('pack/tests/content.spec.ts', { ENTITY }),
  });
  writeFeature(dir, { id: feature, label: toLabel(name), description: 'A list to add to, which is what this pack starts as.' });

  // In a checkout of apack the packages are there already. Anywhere else `npm install` brings them, and generates then
  const inCheckout = checkoutFor(dir) !== undefined;
  if (inCheckout) await (await import('../build/codegen.ts')).regenerateAfterScaffold(dir);

  console.log(`\nCreated pack "${name}" at ./${name}/`);
  console.log(`\nWhere to start:`);
  console.log(`  ${PACK_FILE}: what the pack is made of`);
  console.log(`  src/features/${feature}/feature.ts: what its feature stores, shows and can be asked`);
  console.log(`  src/features/${feature}/page.vue: that feature's page`);
  console.log(`\nNext steps:`);
  console.log(`  cd ${name}`);
  if (!inCheckout) {
    const upgrade = npmUpgradeStep();
    if (upgrade) console.log(`  ${upgrade}`);
    console.log(`  npm install`);
  }
  console.log(`  npm test`);
  console.log(`  apack pack add feature <name> --description "What the feature does"`);
  console.log(`  apack pack build`);
  console.log(`\nREADME.md has the rest.`);
}
