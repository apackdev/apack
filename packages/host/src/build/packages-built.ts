/**
 * Whether the packages a pack resolves (`@apackdev/sdk`, `/ui`, `/testing`, `/tools`) are built from the source beside
 * them. The repository's runner knows, since each is one of its steps (`scripts/lib/steps.ts`), and
 * `scripts/ensure-packages-built.ts` is the command over it: `npm run packages:ensure`, which builds the ones that are
 * behind, and `--check`, which only names them. This is how a process that has loaded those builds asks.
 */
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The file whose presence says that a directory is an apack checkout and not an installed package: the command that
 * builds the packages, so whoever finds one can run it
 */
export const CHECKOUT_MARKER = path.join('scripts', 'ensure-packages-built.ts');

/** The checkout `directory` is in, or undefined outside one */
export function checkoutAround(directory: string): string | undefined {
  for (let root = directory; ; root = path.dirname(root)) {
    if (fs.existsSync(path.join(root, CHECKOUT_MARKER))) return root;
    if (root === path.dirname(root)) return undefined;
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The checkout this runs in, or where the bundle that holds this module is, which nothing asks for outside one */
export const REPO_ROOT = checkoutAround(HERE) ?? HERE;

/**
 * Set by whoever has built the packages, for everything it starts, which then takes them as they are. The runner sets it
 * for every step: one that had them built again would wait for the run it is part of
 */
export const PACKAGES_PREBUILT_ENV = 'APACK_PACKAGES_PREBUILT';

/**
 * Throws, naming them, when packages of the checkout around `directory` are not built from the source that is there now.
 * It builds none: the process that asks has loaded some of them already. Outside a checkout there is nothing to ask.
 */
export async function packagesBuiltOrRefuse(directory = HERE): Promise<void> {
  const root = checkoutAround(directory);
  if (root === undefined || process.env[PACKAGES_PREBUILT_ENV] === '1') return;
  await new Promise<void>((resolve, reject) => {
    execFile(process.execPath, [path.join(root, CHECKOUT_MARKER), '--check'], { cwd: root }, (failure, _printed, why) => {
      if (failure) reject(new Error(why.trim() || failure.message));
      else resolve();
    });
  });
}
