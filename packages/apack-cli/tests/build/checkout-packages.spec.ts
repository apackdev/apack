// A pack compiles and runs against the @apackdev packages' dist. When that dist belongs to a checkout it is
// built on demand, so the commands that load it (apack pack test, apack pack dev) ask the checkout to refresh it.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkoutFor, checkoutWorkspaces, ensureCheckoutPackages } from '../../src/build/checkout-packages';
import { buildCommand } from '../../src/commands/build';
import { contractTest } from '../../src/commands/test';
import { CHECKOUT_MARKER, PACKAGES_PREBUILT_ENV, REPO_ROOT } from '@apackdev/host/build/packages-built';

const tmpDirs: string[] = [];
// A step of the chain is told that they are built, which is said of this checkout and not of the ones made here
beforeEach(() => vi.stubEnv(PACKAGES_PREBUILT_ENV, undefined));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** What a checkout made here builds its packages with: it leaves the environment it was started with */
const BUILDS = `import fs from 'node:fs';
fs.writeFileSync('environment.json', JSON.stringify({ binary: process.env.ESBUILD_BINARY_PATH, marker: process.env.APACK_TEST_BOOTSTRAP_MARKER }));
`;

/** A pack linked to a checkout of its own, and the environment that checkout's packages were built in once they were */
function packOfItsOwnCheckout(builds = BUILDS): { dir: string; ensuredWith: () => Record<string, string> | undefined } {
  const dir = pack('none');
  const checkout = path.join(dir, 'checkout');
  const sdk = path.join(checkout, 'packages/sdk');
  fs.mkdirSync(sdk, { recursive: true });
  fs.writeFileSync(path.join(sdk, 'package.json'), JSON.stringify({ name: '@apackdev/sdk' }));
  fs.writeFileSync(path.join(checkout, 'package.json'), JSON.stringify({ type: 'module' }));
  fs.mkdirSync(path.dirname(path.join(checkout, CHECKOUT_MARKER)), { recursive: true });
  fs.writeFileSync(path.join(checkout, CHECKOUT_MARKER), builds);
  const modules = path.join(dir, 'node_modules/@apackdev');
  fs.mkdirSync(modules, { recursive: true });
  fs.symlinkSync(sdk, path.join(modules, 'sdk'), 'dir');
  const ran = path.join(checkout, 'environment.json');
  return { dir, ensuredWith: () => (fs.existsSync(ran) ? JSON.parse(fs.readFileSync(ran, 'utf8')) : undefined) };
}

it('scopes a selected compiler binary to the pack rather than checkout setup', async () => {
  const { dir, ensuredWith } = packOfItsOwnCheckout();
  vi.stubEnv('ESBUILD_BINARY_PATH', 'selected-pack-binary');
  vi.stubEnv('APACK_TEST_BOOTSTRAP_MARKER', 'preserved');
  await ensureCheckoutPackages(dir, 'pipe');
  expect(ensuredWith()).toEqual({ marker: 'preserved' });
  expect(process.env.ESBUILD_BINARY_PATH).toBe('selected-pack-binary');
});

it('refuses to go on with packages that the checkout could not build', async () => {
  const { dir } = packOfItsOwnCheckout('process.exit(1);');
  await expect(ensureCheckoutPackages(dir, 'pipe')).rejects.toThrow('could not build its packages');
});

it('asks for no build where they are said to be built', async () => {
  const { dir, ensuredWith } = packOfItsOwnCheckout();
  vi.stubEnv(PACKAGES_PREBUILT_ENV, '1');
  await ensureCheckoutPackages(dir, 'pipe');
  expect(ensuredWith()).toBeUndefined();
});

function pack(link: 'checkout' | 'installed' | 'none'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-checkout-for-'));
  tmpDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'link-pack', type: 'module' }));
  const modules = path.join(dir, 'node_modules', '@apackdev');
  if (link === 'checkout') {
    fs.mkdirSync(modules, { recursive: true });
    fs.symlinkSync(path.join(REPO_ROOT, 'packages', 'apack-sdk'), path.join(modules, 'sdk'), 'dir');
  } else if (link === 'installed') {
    // What npm delivers: a real directory under node_modules, with no checkout above it
    fs.mkdirSync(path.join(modules, 'sdk'), { recursive: true });
    fs.writeFileSync(
      path.join(modules, 'sdk', 'package.json'),
      JSON.stringify({
        name: '@apackdev/sdk',
        version: '0.1.0',
        exports: { './package.json': './package.json' },
      }),
    );
  }
  return dir;
}

describe("the checkout a pack's @apackdev packages come from", () => {
  it('is the apack checkout when the packages are linked to one', () => {
    expect(checkoutFor(pack('checkout'))).toBe(REPO_ROOT);
  });

  it('is nothing when the packages are installed, so a command has nothing to build', () => {
    expect(checkoutFor(pack('installed'))).toBeUndefined();
  });

  it('is nothing when the pack has no @apackdev/sdk at all', () => {
    expect(checkoutFor(pack('none'))).toBeUndefined();
  });

  it('has the packages with source for a watcher to follow, those that others are made with included', () => {
    const { dir } = packOfItsOwnCheckout();
    // Its whole name, which only the system's own answer has on Windows, where a temporary folder may go by a short one
    const packages = path.join(fs.realpathSync.native(dir), 'checkout/packages');
    const workspace = (folder: string, name: string, inside: string) => {
      fs.mkdirSync(path.join(packages, folder, inside), { recursive: true });
      fs.writeFileSync(path.join(packages, folder, 'package.json'), JSON.stringify({ name }));
    };
    workspace('sdk', '@apackdev/sdk', 'src');
    workspace('host', '@apackdev/host', 'src');
    workspace('styles', '@apackdev/styles', 'css');
    workspace('server', '@app/server', 'src');
    expect(checkoutWorkspaces(dir).sort()).toEqual([path.join(packages, 'host'), path.join(packages, 'sdk')]);
  });

  it('has nothing for the watcher of an installed pack', () => {
    expect(checkoutWorkspaces(pack('installed'))).toEqual([]);
    expect(checkoutWorkspaces(pack('none'))).toEqual([]);
  });
});

describe("a checkout's packages are brought up to date before what loads them", () => {
  it('by apack pack build, before it reads the pack', async () => {
    const { dir, ensuredWith } = packOfItsOwnCheckout();
    fs.writeFileSync(path.join(dir, 'apack.json'), '{}');
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    await expect(buildCommand(['--codegen'])).rejects.toThrow('apack.json is invalid');
    expect(ensuredWith()).toBeDefined();
  });

  it("by apack pack test, before the pack's vitest starts", async () => {
    const { dir, ensuredWith } = packOfItsOwnCheckout();
    fs.writeFileSync(path.join(dir, 'vitest.config.ts'), '');
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules/vitest'), path.join(dir, 'node_modules/vitest'), 'dir');
    let ensured: unknown;
    await contractTest(dir, [], () => {
      ensured = ensuredWith();
      return 0;
    });
    expect(ensured).toBeDefined();
  });

  // What names the checkout's profile resolves the packages as the launcher loads, before any build of the pack
  it('by npm run dev, before its launcher starts', () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8')) as { scripts: Record<string, string> };
    const launchers = Object.entries(scripts).filter(([, command]) => command.includes('packages/dev-mode.js'));
    expect(launchers.map(([name]) => name)).toContain('dev');
    for (const [name, command] of launchers) expect(command, name).toMatch(/^npm run packages:ensure && /);
  });
});

describe("the checkout a pack's @apackdev packages come from", () => {
  // Asking only the SDK would miss this: the linked package's dist is built on demand and would be used
  // stale, with nothing saying so
  it('is the checkout when any one package is linked to it, not only @apackdev/sdk', () => {
    const dir = pack('installed');
    const modules = path.join(dir, 'node_modules', '@apackdev');
    fs.symlinkSync(path.join(REPO_ROOT, 'packages', 'apack-ui'), path.join(modules, 'ui'), 'dir');
    expect(checkoutFor(dir)).toBe(REPO_ROOT);
  });
});
