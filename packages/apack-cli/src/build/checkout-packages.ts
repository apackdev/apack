// Fixer 3 of the package-freshness doors (the doors are listed in packages/apack-testing/CLAUDE.md):
// A pack compiles and runs against the @apackdev packages' published dist. When those packages come from
// an apack checkout (a linked pack, the in-repo fixtures), that dist is built on demand and can be
// behind the checkout's source — so a command that loads it asks the checkout to bring it up to date.
// Installed packages have nothing to build: their dist is what npm delivered.
import { createRequire } from 'node:module';
import { spawn, type StdioOptions } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { CHECKOUT_MARKER, REPO_ROOT, buildUnitsIn, stalePackageUnits, type BuildUnit } from '@apackdev/host/build/packages-built';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/**
 * The packages a pack depends on whose dist a checkout builds on demand. Every one is asked, because a
 * pack need not link them all: with @apackdev/sdk installed from the registry and @apackdev/ui linked to a
 * checkout, asking only the SDK would find no checkout and leave that linked dist stale and silent. The
 * pack's @elmdb/ears is its SDK's, whose `dist` comes built in elmdb's release, or from the local checkout
 * `npm run deps:local` points it at, which has to be built there: not this.
 */
const CHECKOUT_PACKAGES = ['@apackdev/sdk', '@apackdev/ui', '@apackdev/testing', '@apackdev/cli'];

/** The checkout a package resolves into from `packDir`, or undefined for an installed copy */
function checkoutOf(packDir: string, pkg: string): string | undefined {
  let dir: string;
  try {
    dir = path.dirname(fs.realpathSync.native(createRequire(path.join(packDir, 'package.json')).resolve(`${pkg}/package.json`)));
  } catch {
    return undefined; // Not installed here, or it exports no package.json: nothing to build either way
  }
  for (let root = path.dirname(path.dirname(dir)); root !== path.dirname(root); root = path.dirname(root)) {
    if (fs.existsSync(path.join(root, CHECKOUT_MARKER))) return root;
  }
  return undefined;
}

/** The apack checkout a pack's @apackdev packages come from, or undefined when they are all installed */
export function checkoutFor(packDir: string): string | undefined {
  for (const pkg of CHECKOUT_PACKAGES) {
    const checkout = checkoutOf(packDir, pkg);
    if (checkout) return checkout;
  }
  return undefined;
}

/** The build units of the checkout a pack's packages come from; none when they are all installed */
export function checkoutBuildUnits(packDir: string): BuildUnit[] {
  const checkout = checkoutFor(packDir);
  return checkout ? Object.values(buildUnitsIn(checkout)) : [];
}

/**
 * Builds the checkout's packages when their sources moved since the last build, so what this command loads is what the
 * checkout says. For a pack whose packages are installed there is nothing to do.
 *
 * @param stdio where that build's own output goes. A command whose stdout is data passes `['ignore', 2, 2]`, since npm's
 * two banner lines in front of the one JSON envelope `npm run dev:drive -- --eval` prints would corrupt it.
 */
export async function ensureCheckoutPackages(packDir: string, stdio: StdioOptions = 'inherit'): Promise<void> {
  const checkout = checkoutFor(packDir);
  if (!checkout) return;
  // This CLI's own checkout can be asked here; another one is asked by its own script
  if (checkout === REPO_ROOT && stalePackageUnits().length === 0) return;
  const failed = (why: string) =>
    new Error(`The apack checkout at ${checkout} could not build its packages, so this pack would load a stale copy of them${why}`);
  // npm is a shell script on Windows, which spawn cannot launch without one
  const windows = process.platform === 'win32';
  const build = spawn(windows ? 'npm.cmd' : 'npm', ['run', 'packages:ensure'], {
    cwd: checkout,
    stdio,
    shell: windows,
    // A binary chosen for the pack's own esbuild need not be the version the checkout's tools have
    env: { ...process.env, ESBUILD_BINARY_PATH: undefined },
  });
  const [code] = (await once(build, 'exit').catch((error: unknown) => {
    // It never ran, so nothing was printed that says why
    throw failed(`: ${errorMessage(error)}`);
  })) as [number | null];
  if (code !== 0) throw failed('');
}
