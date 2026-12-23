// The app a pack command runs: a built apack checkout or a packaged `.app`. `--host` or `APACK_HOST` names it; without
// one it is the checkout the pack is linked to. A pack whose packages are installed from a release has no checkout, so
// there the app has to be named.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import envPaths from 'env-paths';
import semver from 'semver';
import { parseAppEnv, type AppChannel } from '@apackdev/sdk/env';
import { checkoutFor } from '../build/checkout-packages';

/** An app to launch a pack in: a built monorepo checkout, or a packaged app build. */
export type PackHost = { kind: 'source'; root: string } | { kind: 'packaged'; executable: string; version: string };

export interface CliDirs {
  /** Machine state the CLI owns and the app does not: the profiles `npm run dev:open --` creates */
  data: string;
}

export function cliDirs(): CliDirs {
  return { data: envPaths('apack-cli', { suffix: '' }).data };
}

/** `~/apack` → the home directory's apack. */
export function expandHome(input: string): string {
  return input === '~' || input.startsWith('~/') ? path.join(os.homedir(), input.slice(1)) : input;
}

/** Missing pieces of a monorepo checkout needed to launch a pack in it; empty when usable. */
export function sourceAppProblems(root: string): string[] {
  const problems: string[] = [];
  if (!fs.existsSync(path.join(root, 'packages', 'entry-point.mjs'))) return ['not an apack checkout (no packages/entry-point.mjs)'];
  if (!fs.existsSync(path.join(root, 'node_modules', 'electron'))) problems.push('node_modules/electron is missing (run npm install)');
  for (const pkg of ['main', 'renderer']) {
    if (!fs.existsSync(path.join(root, 'packages', pkg, 'dist')))
      problems.push(`packages/${pkg}/dist is missing (run npm run build:default-setup && npm run build:runtime)`);
  }
  return problems;
}

export function sourceTarget(root: string, from: string): PackHost & { kind: 'source' } {
  const resolved = path.resolve(expandHome(root));
  const problems = sourceAppProblems(resolved);
  if (problems.length > 0) {
    throw new Error(`${from} (${resolved}) can't be used:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  return { kind: 'source', root: fs.realpathSync(resolved) };
}

/** The app package inside a packaged build, which electron-builder ships unpacked (`asar: false`). */
function packagedAppDir(executable: string): string {
  return path.join(path.dirname(path.dirname(executable)), 'Resources', 'app');
}

/** Reads the packaged app's authoritative channel; release tags and executable names can differ. */
export function packagedHostChannel(executable: string): AppChannel {
  const manifest = path.join(packagedAppDir(executable), 'build-manifest.json');
  const channel = parseAppEnv(JSON.parse(fs.readFileSync(manifest, 'utf-8')).channel);
  if (channel !== 'production' && channel !== 'beta' && channel !== 'preview') throw new Error(`Invalid packaged channel in ${manifest}`);
  return channel;
}

/** An explicit .app bundle, or a built source checkout. */
function pathTarget(input: string, from: string): PackHost {
  const root = path.resolve(expandHome(input));
  if (!root.endsWith('.app')) return sourceTarget(root, from);
  const resources = path.join(root, 'Contents', 'Resources', 'app');
  const metadata = JSON.parse(fs.readFileSync(path.join(resources, 'build-manifest.json'), 'utf-8'));
  const executable = path.join(root, 'Contents', 'MacOS', metadata.productName);
  packagedHostChannel(executable);
  fs.accessSync(executable, fs.constants.X_OK);
  return { kind: 'packaged', executable, version: metadata.version };
}

/** Repository entry points supply their own checkout, never a public selection request. */
export function resolveRepositoryHost(root: string): PackHost & { kind: 'source' } {
  const host = sourceTarget(root, 'the repository checkout');
  announceHost(host, 'the repository checkout');
  return host;
}

export interface HostFlags {
  /** Explicit checkout or .app bundle path. */
  host?: string;
  /** Build the pack as a release before testing it, so the tests run what a release ships */
  release?: boolean;
  args: string[];
  /**
   * The pack is already built and must not be rebuilt. For a caller that built it in an earlier step — the
   * repo's `test:external-pack:contract` before its `:app` half — because a rebuild here destroys the
   * pack's `dist` for the length of the build, and anything else reading that tree meanwhile sees a pack
   * that is not built. The freshness the rebuild bought is checked instead, not dropped.
   */
  prebuilt?: boolean;
}

/** Parse executable selection separately from pack build options. */
export function parseHostFlags(argv: string[]): HostFlags {
  const flags: HostFlags = { args: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const [name, inline] = arg.split(/=(.*)/s, 2);
    if (name === '--host') {
      if (flags.host !== undefined) throw new Error('Specify --host once.');
      const value = inline ?? argv[++i];
      if (!value || value.startsWith('-')) throw new Error('--host needs a path');
      flags.host = path.resolve(expandHome(value));
    } else if (name === '--release' || name === '--prebuilt') {
      if (inline !== undefined) throw new Error(`${name} does not take a value.`);
      if (name === '--release') flags.release = true;
      else flags.prebuilt = true;
    } else flags.args.push(arg);
  }
  return flags;
}

export interface HostResolutionOptions {
  flags: HostFlags;
  /** The range the pack's manifest declares, `*` for none */
  hostVersion: string;
  /** The pack being worked on, or the directory a command was run from when there is no pack */
  from?: string;
  env?: NodeJS.ProcessEnv;
  /** Injected for tests; defaults to `checkoutFor` */
  checkout?: (from: string) => string | undefined;
}

/** One description of the resolved host for command output. */
export function hostLabel(app: PackHost): string {
  return app.kind === 'source' ? `apack from ${app.root}` : `apack ${packagedHostChannel(app.executable)} ${app.version}`;
}

function announceHost(app: PackHost, from: string): void {
  console.error(`Using ${hostLabel(app)} (${from})`);
}

const NAME_A_HOST = 'Name one with --host <path> or APACK_HOST: an apack checkout, or an app such as /Applications/apack.app.';

export function deriveHost({ flags, env = process.env, from, checkout = checkoutFor }: HostResolutionOptions): {
  target: PackHost;
  from: string;
} {
  if (flags.host) return { from: '--host', target: pathTarget(flags.host, `--host ${flags.host}`) };
  if (env.APACK_HOST) return { from: 'APACK_HOST', target: pathTarget(env.APACK_HOST, `APACK_HOST=${env.APACK_HOST}`) };
  const linked = checkout(from ?? process.cwd());
  if (linked === undefined) throw new Error(`No app to run this pack in. ${NAME_A_HOST}`);
  return { from: 'the checkout this pack is linked to', target: sourceTarget(linked, 'The apack checkout this pack is linked to') };
}

/** The app a command **launches**, derived and validated, and stated so the derivation is never silent. */
export function resolvePackHost(options: HostResolutionOptions): PackHost {
  const { target, from } = deriveHost(options);
  if (options.hostVersion !== '*') {
    const version =
      target.kind === 'packaged' ? target.version : JSON.parse(fs.readFileSync(path.join(target.root, 'package.json'), 'utf-8')).version;
    if (typeof version !== 'string' || !semver.satisfies(version, options.hostVersion, { includePrerelease: true })) {
      throw new Error(`Host ${version} does not satisfy hostVersion ${options.hostVersion}.`);
    }
  }
  announceHost(target, from);
  return target;
}

/**
 * The packages directory of the app a pack is installed into, which says what packs that app ships. Only that much of a
 * checkout is asked for, not the builds launching it takes.
 */
export function hostPackagesDir(host: string | undefined, env: NodeJS.ProcessEnv = process.env): string {
  const named = host ?? env.APACK_HOST;
  const inPackage = (executable: string) => path.join(packagedAppDir(executable), 'packages');
  const inPath = (root: string) => path.join(root, ...(root.endsWith('.app') ? ['Contents', 'Resources', 'app'] : []), 'packages');
  const dir = named
    ? inPath(path.resolve(expandHome(named)))
    : env.APACK_HOST_EXECUTABLE
      ? inPackage(env.APACK_HOST_EXECUTABLE)
      : env.APACK_HOST_ROOT && inPath(env.APACK_HOST_ROOT);
  if (!dir) throw new Error(`Which app is the pack for? ${NAME_A_HOST}`);
  if (!fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Not an app: it has no ${dir}`);
  return dir;
}

/** Pin what a child process runs to one build; discard the selection it would otherwise repeat. */
export function setHostHandoff(host: PackHost, env: NodeJS.ProcessEnv): void {
  for (const key of ['APACK_HOST', 'APACK_HOST_ROOT', 'APACK_HOST_EXECUTABLE']) delete env[key];
  if (host.kind === 'source') env.APACK_HOST_ROOT = host.root;
  else env.APACK_HOST_EXECUTABLE = host.executable;
}
