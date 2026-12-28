// What the chain refuses before it runs anything: an install that is not what the checkout pins
// (`scripts/lib/installed-dependencies.ts`). Each case builds the checkout it asks about, since the live one
// happening to be current would make every refusal here pass by saying nothing.
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { duplicateCopies, linkedFiles, lockfileDrift } from '../../../scripts/lib/installed-dependencies.ts';
import { missingBroker, unnamedBroker } from '../../../scripts/lib/broker-installed.mjs';
import { forgetLocked, pruneNestedOverrides, verifyHoistedOverrides } from '../../../scripts/lib/external-packages.mjs';

let dir: string | undefined;
afterEach(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});
const aDir = (prefix: string): string => (dir = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), prefix))));

const entry = (version: string, extra: Record<string, unknown> = {}) => ({
  version,
  resolved: `https://registry.npmjs.org/x/-/x-${version}.tgz`,
  integrity: `sha512-${version}`,
  ...extra,
});

/** A checkout whose lockfile pins `locked` and whose install recorded `installed`, or that has no install at all */
function aCheckout(locked: Record<string, unknown>, installed?: Record<string, unknown>): string {
  const root = aDir('installed-deps-');
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...locked } }));
  if (installed !== undefined) {
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: installed }));
  }
  return root;
}

describe('one copy of what the app loads once', () => {
  const linked = (target: string) => ({ resolved: target, link: true });

  // Links, as `npm run deps:local` installs a local checkout's packages
  it('says nothing when EARS and elmdb are each one copy, however many links reach it', () => {
    expect(
      duplicateCopies(
        aCheckout(
          {},
          {
            'node_modules/@elmdb/ears': linked('../elmdb/packages/ears'),
            'packages/server/node_modules/@elmdb/ears': linked('../elmdb/packages/ears'),
            'node_modules/elmdb': linked('../elmdb/crates/elmdb-node'),
            '../elmdb/packages/ears': { version: '0.0.0' },
          },
        ),
      ),
    ).toEqual([]);
  });

  // The layout npm writes when a package pins EARS to another range than the SDK's: the lockfile pins both, so only
  // this refusal sees it
  it('refuses a second copy, naming the package, where each is, and the fix', () => {
    const refusals = duplicateCopies(
      aCheckout(
        {},
        {
          'node_modules/@elmdb/ears': linked('../elmdb/packages/ears'),
          'node_modules/@apackdev/tools/node_modules/@elmdb/ears': entry('0.0.1'),
          'node_modules/elmdb': linked('../elmdb/crates/elmdb-node'),
        },
      ),
    );
    expect(refusals).toEqual([
      expect.stringContaining(
        '@elmdb/ears is installed 2 times (node_modules/@elmdb/ears, node_modules/@apackdev/tools/node_modules/@elmdb/ears)',
      ),
    ]);
    expect(refusals[0]).toContain('npm dedupe');
  });

  it('holds for this checkout', () => {
    expect(duplicateCopies(REPO_ROOT)).toEqual([]);
  });
});

describe('node_modules against package-lock.json', () => {
  it('says nothing when npm recorded installing what the lockfile pins', () => {
    const pinned = { 'node_modules/msgpackr': entry('2.1.4'), 'packages/server': { link: true } };
    expect(lockfileDrift(aCheckout(pinned, pinned))).toBeUndefined();
  });

  it('refuses a package installed at another version than the lockfile pins, naming both and `npm ci`', () => {
    const refusal = lockfileDrift(aCheckout({ 'node_modules/msgpackr': entry('2.1.4') }, { 'node_modules/msgpackr': entry('1.11.9') }));
    expect(refusal).toContain('msgpackr 1.11.9 where the lockfile has 2.1.4');
    expect(refusal).toContain('npm ci');
  });

  it('refuses a package the lockfile pins that was never installed, and one installed that it no longer pins', () => {
    const refusal = lockfileDrift(
      aCheckout({ 'node_modules/spdx-satisfies': entry('6.0.0') }, { 'node_modules/left-behind': entry('1.0.0') }),
    );
    expect(refusal).toContain('1 in the lockfile and not installed: spdx-satisfies');
    expect(refusal).toContain('1 installed and not in the lockfile: left-behind');
  });

  it('does not count an optional package for another platform, which npm leaves out by design', () => {
    const locked = {
      'node_modules/@esbuild/linux-x64': entry('0.25.0', { optional: true }),
      'node_modules/fsevents': entry('2.3.3', { devOptional: true }),
    };
    expect(lockfileDrift(aCheckout(locked, {}))).toBeUndefined();
  });

  it('refuses a checkout with nothing installed', () => {
    expect(lockfileDrift(aCheckout({ 'node_modules/msgpackr': entry('2.1.4') }))).toContain('nothing is installed');
  });
});

describe("the terminal broker's platform package", () => {
  /**
   * A checkout whose `@apackdev/terminal` names `listed` as its platform packages and answers a binary only when
   * `installed`, as the real one answers from its platform package
   */
  function aCheckout(listed: string[], installed: boolean): string {
    const root = aDir('broker-installed-');
    const pkg = path.join(root, 'node_modules', '@apackdev', 'terminal');
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), '{}');
    fs.writeFileSync(
      path.join(pkg, 'package.json'),
      JSON.stringify({
        name: '@apackdev/terminal',
        main: 'index.js',
        optionalDependencies: Object.fromEntries(listed.map((name) => [name, 'https://x.invalid/t.tgz'])),
      }),
    );
    fs.writeFileSync(
      path.join(pkg, 'index.js'),
      `module.exports = { PACKAGE_NAME: '@apackdev/terminal-here', BINARY_NAME: 'apack-terminal',
      brokerBinary: () => ${installed ? "'/bin/apack-terminal'" : 'undefined'}, brokerBinaryPath: () => '/bin/apack-terminal' };`,
    );
    return root;
  }

  it('refuses an install the platform package went missing from, naming it', () => {
    const refusal = missingBroker(aCheckout(['@apackdev/terminal-here', '@apackdev/terminal-there'], false));
    expect(refusal).toContain('@apackdev/terminal-here');
    expect(refusal).toContain('npm ci');
  });

  it('says nothing when it is there, or when no package is built for this platform', () => {
    expect(missingBroker(aCheckout(['@apackdev/terminal-here'], true))).toBeUndefined();
    expect(missingBroker(aCheckout(['@apackdev/terminal-there'], false))).toBeUndefined();
  });

  /** `aCheckout` as `npm run deps:local` leaves it: the package is a link to where the broker's own checkout has it */
  function linkedCheckout(answersItsOwn = false): { root: string; checkout: string } {
    const root = aCheckout(['@apackdev/terminal-here'], answersItsOwn);
    const checkout = path.join(root, 'apack-terminal');
    const installed = path.join(root, 'node_modules', '@apackdev', 'terminal');
    fs.mkdirSync(checkout);
    fs.renameSync(installed, path.join(checkout, 'node'));
    fs.symlinkSync(path.join(checkout, 'node'), installed, process.platform === 'win32' ? 'junction' : 'dir');
    return { root, checkout };
  }

  it("lets a local checkout's install be, and asks for its broker by name before a check runs", () => {
    const { root, checkout } = linkedCheckout();
    expect(missingBroker(root)).toBeUndefined();

    const built = path.join(checkout, 'target', 'release', 'apack-terminal');
    expect(unnamedBroker(root, undefined)).toContain(`APACK_TERMINAL_BINARY="${built}"`);
    // Named before it is built
    expect(unnamedBroker(root, built)).toContain(`${built}, which does not exist`);
    fs.mkdirSync(path.dirname(built), { recursive: true });
    fs.writeFileSync(built, '');
    expect(unnamedBroker(root, built)).toBeUndefined();
  });

  it('asks for no name where the package answers a broker, linked or installed', () => {
    expect(unnamedBroker(linkedCheckout(true).root, undefined)).toBeUndefined();
    fs.rmSync(dir!, { recursive: true, force: true });
    expect(unnamedBroker(aCheckout(['@apackdev/terminal-here'], true), undefined)).toBeUndefined();
  });
});

describe('override switching cleanup and hoisting verification', () => {
  const dirLinkType: fs.symlink.Type = process.platform === 'win32' ? 'junction' : 'dir';

  it('prunes nested workspace copies and stale root/workspace symlinks for switched packages while preserving real root and unrelated packages', () => {
    const root = aDir('prune-nested-');
    // Real root directory stays untouched (safe if npm install fails); stale root symlink (left by deps:local) is pruned
    fs.mkdirSync(path.join(root, 'node_modules', '@elmdb', 'ears'), { recursive: true });
    fs.symlinkSync(path.join(root, 'local-elmdb'), path.join(root, 'node_modules', 'elmdb'), dirLinkType);
    // Workspace A has a scoped directory + unrelated package
    fs.mkdirSync(path.join(root, 'packages', 'host', 'node_modules', '@elmdb', 'ears'), { recursive: true });
    fs.mkdirSync(path.join(root, 'packages', 'host', 'node_modules', 'other-pkg'), { recursive: true });
    // Workspace B has a broken symlink for an unscoped package and a valid symlink for a scoped one
    fs.mkdirSync(path.join(root, 'packages', 'server', 'node_modules', '@elmdb'), { recursive: true });
    fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(root, 'packages', 'server', 'node_modules', 'elmdb'), dirLinkType);
    fs.symlinkSync(
      path.join(root, 'node_modules', '@elmdb', 'ears'),
      path.join(root, 'packages', 'server', 'node_modules', '@elmdb', 'ears'),
      dirLinkType,
    );

    const removed = pruneNestedOverrides(root, ['elmdb', '@elmdb/ears']).sort();
    expect(removed).toEqual([
      'node_modules/elmdb',
      'packages/host/node_modules/@elmdb/ears',
      'packages/server/node_modules/@elmdb/ears',
      'packages/server/node_modules/elmdb',
    ]);
    // Empty @elmdb scope dirs are cleaned up too; unrelated and real root packages remain
    expect(fs.existsSync(path.join(root, 'packages', 'host', 'node_modules', '@elmdb'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'packages', 'server', 'node_modules', '@elmdb'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'packages', 'host', 'node_modules', 'other-pkg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'node_modules', '@elmdb', 'ears'))).toBe(true);
  });

  it('takes the switched packages out of the lockfile wherever they are, and leaves the rest as npm wrote it', () => {
    const others = { 'node_modules/@elmdb/ears-tools': entry('1.0.0'), 'packages/host': { version: '0.0.1' } };
    const root = aCheckout({
      'node_modules/@elmdb/ears': entry('0.1.0'),
      ...others,
      'packages/host/node_modules/@elmdb/ears': { resolved: '../elmdb/packages/ears', link: true },
    });
    forgetLocked(root, ['@elmdb/ears', 'elmdb']);
    const left = JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...others } }, null, 2);
    expect(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).toBe(`${left}\n`);
  });

  it('verifies release URL overrides are real root directories with package.json and no duplicate nested copies', () => {
    const root = aDir('verify-release-');
    const specs = {
      elmdb: 'https://github.com/apackdev/elmdb/releases/download/pkg-0000000000000000000000000000000000000000/elmdb-0.1.0.tgz',
      '@elmdb/ears':
        'https://github.com/apackdev/elmdb/releases/download/pkg-0000000000000000000000000000000000000000/elmdb-ears-0.1.0.tgz',
    };
    // Empty directory without package.json still counts as missing
    fs.mkdirSync(path.join(root, 'node_modules', 'elmdb'), { recursive: true });
    expect(verifyHoistedOverrides(root, specs)).toEqual([
      'elmdb: missing from root node_modules (no package.json)',
      '@elmdb/ears: missing from root node_modules (no package.json)',
    ]);

    // Real directory for elmdb, leftover symlink for @elmdb/ears
    fs.writeFileSync(path.join(root, 'node_modules', 'elmdb', 'package.json'), '{}');
    const localEars = path.join(root, 'local-ears');
    fs.mkdirSync(localEars, { recursive: true });
    fs.writeFileSync(path.join(localEars, 'package.json'), '{}');
    fs.mkdirSync(path.join(root, 'node_modules', '@elmdb'), { recursive: true });
    fs.symlinkSync(localEars, path.join(root, 'node_modules', '@elmdb', 'ears'), dirLinkType);
    expect(verifyHoistedOverrides(root, specs)).toEqual([
      expect.stringContaining('@elmdb/ears: expected installed package in root node_modules'),
    ]);

    // Replace symlink with real directory, but introduce a nested duplicate copy
    fs.rmSync(path.join(root, 'node_modules', '@elmdb', 'ears'), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, 'node_modules', '@elmdb', 'ears'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', '@elmdb', 'ears', 'package.json'), '{}');
    fs.mkdirSync(path.join(root, 'packages', 'server', 'node_modules', 'elmdb'), { recursive: true });
    expect(verifyHoistedOverrides(root, specs)).toEqual(['elmdb: duplicate nested install at packages/server/node_modules/elmdb']);

    // Clean once the nested copy is gone
    fs.rmSync(path.join(root, 'packages', 'server', 'node_modules', 'elmdb'), { recursive: true, force: true });
    expect(verifyHoistedOverrides(root, specs)).toEqual([]);
  });

  it('verifies file: overrides are root symlinks resolving to the target checkout and allows same-target nested symlinks', () => {
    const root = aDir('verify-local-');
    const targetElmdb = path.join(root, 'sibling-elmdb', 'crates', 'elmdb-node');
    const wrongElmdb = path.join(root, 'other-elmdb', 'crates', 'elmdb-node');
    fs.mkdirSync(targetElmdb, { recursive: true });
    fs.writeFileSync(path.join(targetElmdb, 'package.json'), '{}');
    fs.mkdirSync(wrongElmdb, { recursive: true });
    fs.writeFileSync(path.join(wrongElmdb, 'package.json'), '{}');

    const specs = { elmdb: 'file:sibling-elmdb/crates/elmdb-node' };

    // Real tarball directory left at root (while file: link landed nested) must fail
    fs.mkdirSync(path.join(root, 'node_modules', 'elmdb'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'elmdb', 'package.json'), '{}');
    fs.mkdirSync(path.join(root, 'packages', 'host', 'node_modules'), { recursive: true });
    fs.symlinkSync(targetElmdb, path.join(root, 'packages', 'host', 'node_modules', 'elmdb'), dirLinkType);
    expect(verifyHoistedOverrides(root, specs)).toEqual([
      'elmdb: expected symlink to file:sibling-elmdb/crates/elmdb-node in root node_modules, found a real directory',
      'elmdb: duplicate nested install at packages/host/node_modules/elmdb',
    ]);

    // Symlink pointing at the wrong checkout must fail
    fs.rmSync(path.join(root, 'packages', 'host', 'node_modules', 'elmdb'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'node_modules', 'elmdb'), { recursive: true, force: true });
    fs.symlinkSync(wrongElmdb, path.join(root, 'node_modules', 'elmdb'), dirLinkType);
    expect(verifyHoistedOverrides(root, specs)).toEqual([expect.stringContaining('elmdb: root node_modules symlink resolves to ')]);

    // Root symlink + nested workspace symlink both resolving to the same target checkout pass (single copy)
    fs.rmSync(path.join(root, 'node_modules', 'elmdb'), { recursive: true, force: true });
    fs.symlinkSync(targetElmdb, path.join(root, 'node_modules', 'elmdb'), dirLinkType);
    fs.symlinkSync(targetElmdb, path.join(root, 'packages', 'host', 'node_modules', 'elmdb'), dirLinkType);
    expect(verifyHoistedOverrides(root, specs)).toEqual([]);

    // A nested symlink pointing to a different target (or broken) still fails
    fs.rmSync(path.join(root, 'packages', 'host', 'node_modules', 'elmdb'), { recursive: true, force: true });
    fs.symlinkSync(wrongElmdb, path.join(root, 'packages', 'host', 'node_modules', 'elmdb'), dirLinkType);
    expect(verifyHoistedOverrides(root, specs)).toEqual(['elmdb: duplicate nested install at packages/host/node_modules/elmdb']);
  });
});

it('knows a package that is linked from another checkout by when each of its files was written, and says nothing of one that is installed', () => {
  const root = aDir('linked-deps-');
  const checkout = path.join(root, 'apack');
  const built = path.join(root, 'state/dist/index.js');
  for (const dir of [checkout, path.dirname(built), path.join(root, 'state/node_modules/other')]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(built, '');
  const taking = (spec: string) => {
    fs.writeFileSync(path.join(checkout, 'package.json'), JSON.stringify({ overrides: { '@apackdev/state': spec } }));
    return linkedFiles(checkout);
  };
  expect(taking('https://example.com/state.tgz')).toEqual([]);

  const before = taking('file:../state');
  expect(before.map((file) => path.relative(root, file.split(' ')[0]!))).toEqual(['state', 'state/dist', 'state/dist/index.js']);
  expect(taking('file:../state')).toEqual(before);
  fs.utimesSync(built, 1, 1);
  expect(taking('file:../state')).not.toEqual(before);
});
