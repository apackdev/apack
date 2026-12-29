// Whether the install holds the terminal broker for this platform, asked of `@apackdev/terminal` itself.
//
// **npm skips an optional dependency it fails to fetch, and says nothing.** The broker's binary is in a platform
// package `@apackdev/terminal` names as an optional dependency, so an install whose download of it failed exits 0 and
// leaves an app with no terminal, which it would find out only when a window opened one. The install (postinstall)
// and the chain's first check ask here instead and refuse, naming the package.
//
// **A local checkout has no platform package**, since a release is what packs one. `npm run deps:local` links its
// `@apackdev/terminal`, and the broker that is built there is named in `APACK_TERMINAL_BINARY`, as any build of your
// own is. So the install refuses nothing then, and what runs the checks asks whether one is named.
//
// Plain Node, importing nothing outside `node:`: the postinstall runs it.
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/**
 * @typedef {{ brokerBinary(): string | undefined, brokerBinaryPath(): string | undefined, BINARY_NAME: string, PACKAGE_NAME: string }} Terminal
 *   what `@apackdev/terminal` answers of the broker it installed
 */

/** Where the local checkout's `@apackdev/terminal` is that `root` links, or `undefined` when npm installed a release's @param {string} root */
function linkedTerminal(root) {
  const installed = path.join(root, 'node_modules', '@apackdev', 'terminal');
  return lstatSync(installed, { throwIfNoEntry: false })?.isSymbolicLink() ? realpathSync(installed) : undefined;
}

/**
 * The refusal when this platform's broker package is missing from the install in `root`, or `undefined` when it is
 * there, or `@apackdev/terminal` builds none for this platform (its optional dependencies name no package for it), or
 * is a local checkout's, for which npm fetches none (`unnamedBroker`)
 * @param {string} root
 * @returns {string | undefined}
 */
export function missingBroker(root) {
  if (linkedTerminal(root) !== undefined) return undefined;
  const require = createRequire(path.join(root, 'package.json'));
  /** @type {Terminal} */
  const terminal = require('@apackdev/terminal');
  const manifest = JSON.parse(readFileSync(require.resolve('@apackdev/terminal/package.json'), 'utf8'));
  if (!(terminal.PACKAGE_NAME in (manifest.optionalDependencies ?? {}))) return undefined;
  if (terminal.brokerBinary() !== undefined) return undefined;
  return (
    `${terminal.PACKAGE_NAME}, which holds the terminal broker for this platform, is not installed whole`
    + `${terminal.brokerBinaryPath() ? ` (looked for ${terminal.brokerBinaryPath()} and the files beside it)` : ''}: npm skips an`
    + ' optional dependency it fails to fetch without failing. Run `npm ci` again.'
  );
}

/**
 * The refusal when `root` links a local checkout's `@apackdev/terminal` and nothing says which broker to run with it,
 * or `undefined` when `named` is one that is there, or the checkout answers its own
 * @param {string} root
 * @param {string | undefined} named
 * @returns {string | undefined}
 */
export function unnamedBroker(root, named) {
  const linked = linkedTerminal(root);
  if (linked === undefined) return undefined;
  /** @type {Terminal} */
  const terminal = createRequire(path.join(root, 'package.json'))('@apackdev/terminal');
  if (named ? existsSync(named) : terminal.brokerBinary() !== undefined) return undefined;
  const checkout = path.dirname(linked);
  return (
    `${named ? `APACK_TERMINAL_BINARY names ${named}, which does not exist` : `No terminal broker is named, and ${linked} is linked, which holds none`}.`
    + ` Build it with \`cargo build --release\` in ${checkout}, and run the app and its checks with\n`
    + `  APACK_TERMINAL_BINARY="${path.join(checkout, 'target', 'release', terminal.BINARY_NAME)}"`
  );
}
