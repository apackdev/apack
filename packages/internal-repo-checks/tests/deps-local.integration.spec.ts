// `npm run deps:local`, by the npm that is installed here: how it lays out what an override names is npm's to decide, so
// nothing short of an install says whether the command holds. The app and the checkout it links are small ones made here.
//
// **What it has to end in is one link in the root.** An app that finds a package under each workspace and none in the
// root has as many copies as workspaces, and what the root itself runs (its postinstall) finds none.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { execFileWhileWorking } from '@apackdev/sdk/progress';

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'deps-local-')));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const writeJson = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

/** Runs a command to its exit code and what it said. npm asks no registry: all that it installs here is on the disk */
async function run(cwd: string, command: string, ...args: string[]): Promise<{ status: number; said: string }> {
  const { APACK_TERMINAL_BINARY: _named, ...env } = process.env;
  try {
    const { stdout, stderr } = await execFileWhileWorking(command, args, {
      cwd,
      encoding: 'utf8',
      shell: process.platform === 'win32' && command === 'npm',
      env: { ...env, npm_config_offline: 'true', npm_config_cache: path.join(dir, 'npm-cache'), npm_config_update_notifier: 'false' },
    });
    return { status: 0, said: stdout + stderr };
  } catch (error) {
    const { code, stdout = '', stderr = '' } = error as { code?: unknown; stdout?: string; stderr?: string };
    if (typeof code !== 'number') throw error;
    return { status: code, said: stdout + stderr };
  }
}

/** `@apackdev/terminal` and `@apackdev/terminal-view` in `at`, where a checkout has them. A release's answers a broker */
function writeTerminal(at: string, released: boolean, version = '0.2.0') {
  writeJson(path.join(at, 'node/package.json'), {
    name: '@apackdev/terminal',
    version,
    main: 'index.js',
    ...(released ? {} : { optionalDependencies: { '@apackdev/terminal-here': '0.2.0' } }),
  });
  fs.writeFileSync(
    path.join(at, 'node/index.js'),
    `module.exports = { PACKAGE_NAME: '@apackdev/terminal-here', BINARY_NAME: 'apack-terminal',
      brokerBinary: () => ${released ? '__filename' : 'undefined'}, brokerBinaryPath: () => undefined };`,
  );
  writeJson(path.join(at, 'view/package.json'), { name: '@apackdev/terminal-view', version });
}

/** An app that takes the terminal's packages in two workspaces, installed from tarballs as it is from a release's */
async function anInstalledApp(): Promise<string> {
  const release = path.join(dir, 'release');
  writeTerminal(release, true);
  expect(await run(release, 'npm', 'pack', './node', './view')).toMatchObject({ status: 0 });

  const app = path.join(dir, 'app');
  fs.cpSync(path.join(REPO_ROOT, 'scripts'), path.join(app, 'scripts'), {
    recursive: true,
    filter: (file) => fs.statSync(file).isDirectory() || file.endsWith('.mjs'),
  });
  const tarball = (name: string) => `file:${path.join(release, `${name}-0.2.0.tgz`).split(path.sep).join('/')}`;
  writeJson(path.join(app, 'package.json'), {
    name: 'app',
    version: '1.0.0',
    private: true,
    workspaces: ['packages/*'],
    scripts: { postinstall: 'node scripts/postinstall.mjs' },
    overrides: { '@apackdev/terminal': tarball('apackdev-terminal'), '@apackdev/terminal-view': tarball('apackdev-terminal-view') },
  });
  const dependencies = { '@apackdev/terminal': '0.2.0', '@apackdev/terminal-view': '0.2.0' };
  for (const name of ['host', 'server'])
    writeJson(path.join(app, 'packages', name, 'package.json'), { name, version: '1.0.0', dependencies });
  expect(await run(app, 'git', 'init', '--quiet')).toMatchObject({ status: 0 });
  expect(await run(app, 'npm', 'install')).toMatchObject({ status: 0 });
  return app;
}

it('links a checkout of the terminal once, in the root, and says which broker to name', async (context) => {
  const app = await anInstalledApp();
  const checkout = path.join(dir, 'elsewhere', 'apack-terminal');
  writeTerminal(checkout, false);
  const installed = (name: string) => path.join(app, 'node_modules/@apackdev', name);
  expect(fs.lstatSync(installed('terminal')).isSymbolicLink(), 'the install to switch from is one of a release').toBe(false);

  const { status, said } = await run(app, process.execPath, 'scripts/deps.mjs', 'local', 'apack-terminal', checkout);
  context.skip(said.includes('does not apply a changed override'), said);
  expect(status, said).toBe(0);
  expect(fs.realpathSync(installed('terminal'))).toBe(path.join(checkout, 'node'));
  expect(fs.realpathSync(installed('terminal-view'))).toBe(path.join(checkout, 'view'));
  expect(fs.globSync('packages/*/node_modules/@apackdev/*', { cwd: app })).toEqual([]);
  expect(said).toContain(`APACK_TERMINAL_BINARY="${path.join(checkout, 'target', 'release', 'apack-terminal')}"`);

  // The lockfile says where the link goes too, which is where npm reads what the package depends on
  const lock = JSON.parse(fs.readFileSync(path.join(app, 'package-lock.json'), 'utf8')) as {
    packages: Record<string, { resolved: string }>;
  };
  expect(path.resolve(app, lock.packages['node_modules/@apackdev/terminal']!.resolved)).toBe(path.join(checkout, 'node'));
  expect(await run(app, 'npm', 'ci')).toMatchObject({ status: 0 });
  expect(fs.realpathSync(installed('terminal'))).toBe(path.join(checkout, 'node'));
});

it('links one checkout after another in the root, though their versions differ', async (context) => {
  const app = await anInstalledApp();
  for (const [name, version] of [
    ['ahead', '1.0.0'],
    ['level', '0.2.0'],
  ] as const) {
    const checkout = path.join(dir, name);
    writeTerminal(checkout, false, version);
    const { status, said } = await run(app, process.execPath, 'scripts/deps.mjs', 'local', 'apack-terminal', checkout);
    context.skip(said.includes('does not apply a changed override'), said);
    expect(status, said).toBe(0);
    expect(fs.realpathSync(path.join(app, 'node_modules/@apackdev/terminal'))).toBe(path.join(checkout, 'node'));
    expect(fs.globSync('packages/*/node_modules/@apackdev/*', { cwd: app })).toEqual([]);
  }
});
