// A pack compiles and runs against the @apackdev packages' published dist. When those packages come from an apack
// checkout (a linked pack, the packs in it), that dist is built on demand and can be behind the checkout's source, so a
// command that loads it has the checkout bring it up to date first. Installed packages have nothing to build: their dist
// is what was installed.
import { createRequire } from 'node:module';
import { spawn, type StdioOptions } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { checkoutAround, CHECKOUT_MARKER, PACKAGES_PREBUILT_ENV } from '@apackdev/host/build/packages-built';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/**
 * The packages a pack depends on whose dist a checkout builds on demand. Every one is asked, because a
 * pack need not link them all: with @apackdev/sdk installed from the registry and @apackdev/ui linked to a
 * checkout, asking only the SDK would find no checkout and leave that linked dist stale and silent. The
 * pack's @elmdb/ears is its SDK's, whose `dist` comes built in elmdb's release, or from the local checkout
 * `npm run deps:local` points it at, which has to be built there: not this.
 */
const CHECKOUT_PACKAGES = ['@apackdev/sdk', '@apackdev/ui', '@apackdev/testing', '@apackdev/tools'];

/** The apack checkout a pack's @apackdev packages come from, or undefined when they are all installed */
export function checkoutFor(packDir: string): string | undefined {
  const { resolve } = createRequire(path.join(packDir, 'package.json'));
  for (const name of CHECKOUT_PACKAGES) {
    let manifest: string;
    try {
      manifest = resolve(`${name}/package.json`);
    } catch {
      continue; // Not installed here, or it exports no package.json: nothing to build either way
    }
    const checkout = checkoutAround(path.dirname(fs.realpathSync.native(manifest)));
    if (checkout) return checkout;
  }
  return undefined;
}

/**
 * The workspaces that the packages of a pack's checkout are built from, those that others inline included: each
 * `@apackdev` one with source. None for a pack whose packages are installed
 */
export function checkoutWorkspaces(packDir: string): string[] {
  const checkout = checkoutFor(packDir);
  if (!checkout) return [];
  const packages = path.join(checkout, 'packages');
  return fs
    .readdirSync(packages)
    .map((name) => path.join(packages, name))
    .filter((directory) => {
      const manifest = path.join(directory, 'package.json');
      if (!fs.existsSync(manifest) || !fs.existsSync(path.join(directory, 'src'))) return false;
      return (JSON.parse(fs.readFileSync(manifest, 'utf8')) as { name?: string }).name?.startsWith('@apackdev/') ?? false;
    });
}

/**
 * Builds the checkout's packages when their sources moved since the last build, so what this command loads is what the
 * checkout says. For a pack whose packages are installed there is nothing to do.
 *
 * @param stdio where that build's own output goes. A command whose stdout is data passes `['ignore', 2, 2]`.
 */
export async function ensureCheckoutPackages(packDir: string, stdio: StdioOptions = 'inherit'): Promise<void> {
  if (process.env[PACKAGES_PREBUILT_ENV] === '1') return;
  const checkout = checkoutFor(packDir);
  if (!checkout) return;
  const failed = (why: string) =>
    new Error(`The apack checkout at ${checkout} could not build its packages, so this pack would load a stale copy of them${why}`);
  const build = spawn(process.execPath, [path.join(checkout, CHECKOUT_MARKER)], {
    cwd: checkout,
    stdio,
    // A binary chosen for the pack's own esbuild need not be the version the checkout's tools have
    env: { ...process.env, ESBUILD_BINARY_PATH: undefined },
  });
  const [code] = (await once(build, 'exit').catch((error: unknown) => {
    // It never ran, so nothing was printed that says why
    throw failed(`: ${errorMessage(error)}`);
  })) as [number | null];
  if (code !== 0) throw failed('');
}
