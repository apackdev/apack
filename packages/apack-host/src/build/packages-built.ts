/**
 * Whether the packages a pack resolves (`@apackdev/sdk`, `/ui`, `/testing`, `/cli`) are built from the sources
 * beside them, and the build that refreshes them. `scripts/ensure-packages-built.ts` is the command over this
 * module, run as `npm run packages:ensure` and as `@apackdev/cli`'s `pretest`.
 *
 * Freshness is a success stamp, not a timestamp: output mtimes move for reasons that aren't a build, never
 * move when a source is deleted, and tie on coarse filesystems. So each build runs through `runPackageBuild`,
 * which records a fingerprint of its inputs and a digest of each file it wrote only once the build returns,
 * and fresh means that both still match.
 *
 * A unit's `inputs` name everything its build reads, since a stale unit rebuilds itself and no other.
 * `packagesBuiltOrRefuse` gives a spec the same verdict, so the specs accept exactly what this builds.
 */
import { execFileSync } from 'node:child_process';
import { createHash, hash as cryptoHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { SHARED_INSTANCE_PACKAGES } from './shared-deps.ts';
// The signal list, not a second copy of it: `exclusive-lock.ts` owns which interruptions a release has
// to be hung on, and why `SIGBREAK` is in it. Relative, as every import inside this package is
import { INTERRUPTS } from '../exclusive-lock.ts';
// By path, as the repository's scripts take it: this module runs before any package is built, and `@apackdev/sdk`
// resolves to its `dist` outside a host build
import { _listProcessesSync, _treeOf, IDLE_MS } from '../../../apack-sdk/src/progress.ts';

/**
 * The file whose presence says a directory is an apack checkout, not an installed package: this
 * module's own source. It names itself on purpose. A marker somewhere else looks correct after that file
 * is renamed, and the guard then reads every checkout as an installed package and quietly does nothing —
 * so the only way to break this one is to move the file holding the constant that names it.
 * `package-freshness.spec.ts` asserts it resolves in this repo, so a move fails a test rather than a run.
 */
export const CHECKOUT_MARKER = path.join('packages', 'apack-host', 'src', 'build', 'packages-built.ts');

/**
 * The checkout this file belongs to, found by walking up from wherever it runs. Bundlers inline this
 * module into packages that ship elsewhere (@apackdev/testing's harness, @apackdev/cli), so a root derived
 * from this file's own location would point inside that bundle; walking up finds the checkout when
 * there is one. With no checkout above it there is nothing to be stale against, and the only caller
 * that runs there (`assertCheckoutPackagesFresh`) tests for the marker before reading anything.
 */
function findCheckoutRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (; dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, CHECKOUT_MARKER))) return dir;
  }
  return path.dirname(fileURLToPath(import.meta.url));
}

export const REPO_ROOT = findCheckoutRoot();
const repoFile = (...parts: string[]): string => path.join(REPO_ROOT, ...parts);

interface CheckoutPaths {
  repoFile(...parts: string[]): string;
  pkgFile(pkg: string, ...parts: string[]): string;
}

const checkoutPaths = (root: string): CheckoutPaths => ({
  repoFile: (...parts) => path.join(root, ...parts),
  pkgFile: (pkg, ...parts) => path.join(root, 'packages', pkg, ...parts),
});

/**
 * Read by every build: the scripts that run it and the toolchain it runs with. This module is not among
 * them — it decides *whether* to build and cannot change what a build emits, so it is the cache's
 * implementation rather than an input. Its two jobs that do affect a verdict are covered without it: the units
 * whose bundles *emit* this file watch it through `packages/apack-host/src`, which they declare because they
 * inline it, and each unit's declared paths are part of its own fingerprint, so editing one unit's input set
 * invalidates that unit alone.
 */
const sharedInputs = ({ repoFile }: CheckoutPaths): string[] => [
  repoFile('package.json'),
  repoFile('package-lock.json'),
  repoFile('tsconfig.base.json'),
  repoFile('tsconfig.node.json'),
  repoFile('tsconfig.dom.json'),
];

export interface BuildUnit {
  /** Files and directories the build reads, absolute; a directory is walked */
  readonly inputs: readonly string[];
  /**
   * Trees inside `inputs` that are no part of the fingerprint, and not this unit's own output either: generated files
   * under a directory it declares, which it never reads. Distinct from `outputs`, which must exist for the unit to count
   * as built; one of these need not.
   */
  readonly excludes?: readonly string[];
  /** Paths the build writes; all must exist for the unit to count as built */
  readonly outputs: readonly string[];
  /**
   * What this unit runs, as text, where no file under its `inputs` says it. The package builds leave it unset: each one's
   * command is in the manifest and the script that it declares.
   */
  readonly command?: string;
}

/** A package compiled to its own `dist/` by `scripts/build-package.ts` (or, for @apackdev/ui, build-ui-package.ts) */
function compiled(at: CheckoutPaths, pkg: string, ...extraInputs: string[]): BuildUnit {
  const { repoFile, pkgFile } = at;
  return {
    // The build scripts live in the repo's scripts/, not the package's: of a package's own scripts, only
    // @apackdev/ui's exports are an input of its build
    //
    // The `apack-host/src/build` modules the build script's imports lead to, named rather than the whole `build/`
    // directory, which would rebuild both packages when a module neither reads changes
    inputs: [
      ...sharedInputs(at),
      repoFile('scripts', 'lib', 'published-imports.ts'),
      repoFile('scripts', 'build-package.ts'),
      pkgFile('apack-host', 'src', 'build', 'specifiers.ts'),
      pkgFile('apack-host', 'src', 'build', 'source-resolution.ts'),
      pkgFile('apack-host', 'src', 'build', 'node-options.js'),
      pkgFile('apack-host', 'src', 'build', 'node-options.d.ts'),
      // Reached through this module: it is where the list of inlined packages comes from
      pkgFile('apack-host', 'src', 'build', 'shared-deps.ts'),
      pkgFile('apack-host', 'src', 'build', 'package-directory.ts'),
      // How the built tree gets into place: assembled under `.temp/` and renamed over `dist`, so it decides where
      // the output lands rather than merely whether the build runs — which is what `NOT_A_BUILD_INPUT` is for,
      // and why this is declared instead
      pkgFile('apack-host', 'src', 'replace-dir.ts'),
      ...extraInputs,
      pkgFile(pkg, 'src'),
      pkgFile(pkg, 'package.json'),
      pkgFile(pkg, 'tsconfig.json'),
      pkgFile(pkg, 'tsconfig.package.json'),
    ],
    outputs: [pkgFile(pkg, 'dist')],
  };
}

/**
 * What a bundle **inlines** of each shared-instance package and of EARS (`scripts/bundle-package.ts`): the SDK's source
 * in this checkout, and the built `dist` of the state machines and of EARS as the install put them in `node_modules`
 * (their releases, or the checkout `npm run deps:local` points at), with each one's manifest.
 *
 * Keyed by at least the list of what is shared, so a further shared-instance package fails to compile until it says
 * where its code comes from.
 */
const INLINED_FROM = {
  '@apackdev/sdk': ({ pkgFile }) => [pkgFile('apack-sdk', 'src'), pkgFile('apack-sdk', 'package.json')],
  '@apackdev/state': ({ repoFile }) => [
    repoFile('node_modules', '@apackdev', 'state', 'dist'),
    repoFile('node_modules', '@apackdev', 'state', 'package.json'),
  ],
  '@elmdb/ears': ({ repoFile }) => [
    repoFile('node_modules', '@elmdb', 'ears', 'dist'),
    repoFile('node_modules', '@elmdb', 'ears', 'package.json'),
  ],
} satisfies Record<(typeof SHARED_INSTANCE_PACKAGES)[number], (at: CheckoutPaths) => string[]>
  & Record<string, (at: CheckoutPaths) => string[]>;

/**
 * A package esbuild bundles into `dist/package/`, inlining @apackdev/host, the shared-instance packages and what they
 * link (scripts/bundle-package.ts): the host and the SDK from source, the state machines and EARS from their built `dist`.
 *
 * **It declares every source it inlines, which is the whole of what it reads.** One left out leaves the
 * `@apackdev/cli` and `@apackdev/testing` bundles stale with their stamps reading fresh, and a file the CLI
 * generates is then type-checked against an SDK it doesn't match.
 */
function bundled(at: CheckoutPaths, pkg: string, ...copiedPaths: string[]): BuildUnit {
  const { repoFile, pkgFile } = at;
  return {
    inputs: [
      ...sharedInputs(at),
      repoFile('scripts', 'bundle-package.ts'),
      repoFile('scripts', 'lib', 'published-imports.ts'),
      repoFile('scripts', 'lib', 'external-packages.mjs'),
      ...copiedPaths.map((file) => pkgFile(pkg, file)),
      pkgFile(pkg, 'src'),
      pkgFile(pkg, 'package.json'),
      pkgFile(pkg, 'tsconfig.json'),
      pkgFile('apack-host', 'src'),
      pkgFile('apack-host', 'package.json'),
      pkgFile('apack-pack-format', 'src'),
      pkgFile('apack-pack-format', 'package.json'),
      pkgFile('apack-pack-build', 'src'),
      pkgFile('apack-pack-build', 'package.json'),
      ...Object.values(INLINED_FROM).flatMap((inlined) => inlined(at)),
    ],
    outputs: [
      pkgFile(pkg, 'dist', 'package', 'package.json'),
      pkgFile(pkg, 'dist', 'package', 'dist'),
      ...copiedPaths.map((file) => pkgFile(pkg, 'dist', 'package', file)),
    ],
  };
}

/** What `npm run packages:build` builds in the checkout at `root`, which need not be the one this module runs from. */
export function buildUnitsIn(root: string): Record<string, BuildUnit> {
  const at = checkoutPaths(root);
  return {
    '@apackdev/sdk': compiled(at, 'apack-sdk'),
    '@apackdev/ui': compiled(
      at,
      'apack-ui',
      at.pkgFile('apack-ui', 'tsdown.config.ts'),
      at.repoFile('scripts', 'build-ui-package.ts'),
      at.pkgFile('apack-ui', 'scripts', 'exports.ts'),
    ),
    '@apackdev/testing': bundled(at, 'apack-testing'),
    '@apackdev/cli': (() => {
      const unit = bundled(at, 'apack-cli', 'bin', 'templates');
      return {
        inputs: [...unit.inputs, at.pkgFile('apack-pack-format', 'apack.schema.json')],
        outputs: [...unit.outputs, at.pkgFile('apack-cli', 'dist', 'package', 'apack.schema.json')],
      };
    })(),
  };
}

/**
 * The workspaces `npm run packages:build` builds: `packages/apack-cli/tests/build/package-freshness.spec.ts` holds this
 * list to that script
 */
export const BUILD_UNITS: Record<string, BuildUnit> = buildUnitsIn(REPO_ROOT);

/**
 * The script a workspace's `build:package` runs, repo-relative — read from that workspace's own manifest.
 *
 * `root` is a parameter so that a spec can point it at a tree of its own: editing a real manifest would make that unit
 * stale for every suite that runs beside it.
 *
 * **Not from `BUILD_UNITS[workspace].inputs`.** Two checks ask about those inputs: one walks the build script's imports
 * and requires them to be declared, and one refuses `NOT_A_BUILD_INPUT` for a unit whose build does not inline host
 * source. With the script taken from the list under test, an input left out would take the entry to walk from with it,
 * and the case would pass for having nothing to check.
 */
export function buildScriptFor(workspace: string, root = REPO_ROOT): string {
  const packages = path.join(root, 'packages');
  for (const dir of fs.readdirSync(packages)) {
    const manifest = path.join(packages, dir, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    const pkg = JSON.parse(fs.readFileSync(manifest, 'utf-8')) as { name?: string; scripts?: Record<string, string> };
    if (pkg.name !== workspace) continue;
    const named = /(scripts\/[\w./-]+\.ts)/.exec(pkg.scripts?.['build:package'] ?? '')?.[1];
    if (named === undefined) throw new Error(`${workspace}'s build:package names no script under scripts/`);
    return named;
  }
  throw new Error(`no packages/* declares the name ${workspace}`);
}

/**
 * Modules a build script imports that are deliberately **not** its inputs, and why.
 *
 * Each decides *whether* to build; none can change what a build emits. Watching one would rebuild every
 * package whenever the freshness rule was edited, for output that would be byte-identical. The exception is a
 * build that *inlines* this source, which emits it and therefore watches it.
 *
 * `package-freshness.spec.ts` asserts that no unit names these but those that bundle, which it asks `buildScriptFor` for,
 * and that each of those declares `packages/apack-host/src`, so the exemption is not a hole a unit falls through by
 * declaring nothing. Repo-relative, as that spec resolves them against `REPO_ROOT`.
 */
export const NOT_A_BUILD_INPUT: Record<string, string> = {
  'scripts/ensure-packages-built.ts': 'the command over the freshness rule; it cannot change what "built" means',
  'packages/apack-host/src/build/packages-built.ts':
    'the freshness rule and the stamp protocol itself; '
    + 'the bundles that inline it watch it as ordinary source, and a build that cannot embed it has no verdict '
    + 'that depends on it',
  'packages/apack-host/src/exclusive-lock.ts':
    'the lock the build takes so two of them do not interleave; ' + 'it decides when a build may start, never what one writes',
  'packages/apack-host/src/process-liveness.ts':
    'whether the process named by a lock is still there, which ' + 'is the lock above asking its one question',
  // Still the SDK's own source: a listed file is no input of any other unit, and an ordinary one of its own package
  'packages/apack-sdk/src/progress.ts':
    "how long a wait on the lock lasts — its holder's progress — which decides " + 'when a build may start, never what one writes',
};

/** Stamps and the build lock, outside every output tree so a build can remove its own */
const STAMP_DIR = repoFile('node_modules', '.cache', 'apack-packages-build');
const LOCK_FILE = path.join(STAMP_DIR, 'packages-build.lock');
/** How often a wait looks whether the lock is still held: it returns the moment the holder is gone */
const LOCK_POLL_MS = 200;
/** How often a wait reads the holder's CPU: a listing of every process is too costly for each 200ms poll */
const HOLDER_READ_MS = 5_000;
/**
 * How long a holder may do no work before a waiter gives up on it: half the watchdog's window, because the waiter
 * itself does no work while it waits. A run bounded by `IDLE_MS` — every chain step — would otherwise see its own
 * tree idle for as long as the wait, and kill the waiter at the moment it was about to give up and report.
 */
const HOLDER_IDLE_MS = IDLE_MS / 2;

export const stampFile = (workspace: string): string => path.join(STAMP_DIR, `${workspace.replace(/[@/]/g, '-').replace(/^-/, '')}.json`);

/**
 * Where a bundle records what it read: the esbuild metafile's inputs, repo-relative.
 *
 * **An observation, never a cache key.** A unit's `inputs` stay a declaration, because a record of the last run's reads
 * can't name a file that was not read last time: an edit to a newly imported module would change nothing, and the unit
 * would read fresh over a stale bundle.
 *
 * In a `reads/` subdirectory so it can never be taken for a stamp: `stampFile` names its files in this
 * directory's root, and nothing walking them descends.
 */
export const bundleReadsFile = (workspace: string): string =>
  path.join(STAMP_DIR, 'reads', `${workspace.replace(/[@/]/g, '-').replace(/^-/, '')}.json`);

/** What a bundle read, as its build recorded it, or `undefined` for a bundle that has not been built here */
export function bundleReadsOf(workspace: string): string[] | undefined {
  try {
    const held = JSON.parse(fs.readFileSync(bundleReadsFile(workspace), 'utf-8')) as { files?: unknown };
    return Array.isArray(held.files) ? held.files.filter((f): f is string => typeof f === 'string') : undefined;
  } catch {
    return undefined;
  }
}

/** Records it, with the build that wrote it: a record from another build is not evidence about this one */
export function recordBundleReads(workspace: string, files: readonly string[]): void {
  const file = bundleReadsFile(workspace);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ workspace, at: new Date().toISOString(), files: [...files].sort() }, null, 2)}\n`);
}

/**
 * Whether one declared path covers another: they are equal, or the second lies under the first. The separator is part of
 * the comparison, since `src/buildings` is not under `src/build`.
 */
export const covers = (outer: string, inner: string): boolean => outer === inner || inner.startsWith(`${outer}/`);

/**
 * A path relative to the repo root, always spelled with `/`.
 *
 * Every comparison `covers` makes has a POSIX literal on at least one side, while the other side came from
 * `path.relative`, which separates with backslashes on Windows. Nothing would match there: a unit's own outputs would be
 * hashed into its fingerprint, and it would rebuild every time, which costs a build and reports nothing.
 *
 * So the two sides are spelled the same here, where repo-relative paths are made, rather than in `covers`, which
 * runs once per file per excluded path.
 */
export const repoRelative = (absolute: string): string => path.relative(REPO_ROOT, absolute).split(path.sep).join('/');

/**
 * A config a bundler compiled in order to load it: `bundle-require` writes `<name>.bundled_<id>.mjs` beside
 * the config and removes it again.
 *
 * Skipped because it is there for part of a build and gone at rest, so a fingerprint taken while one exists would
 * record a file the next walk cannot find, and the unit would never read fresh. Its id is random, so no `excludes`
 * entry could name it. `.gitignore` carries the same pattern for the tools that honour one; this walk does not.
 */
const COMPILED_CONFIG = /\.bundled_[^.]+\.[mc]js$/;

/**
 * Every file under a path, repo-relative: the walk a fingerprint is taken over.
 *
 * Exported because **a claim about what a unit reads is evaluated over resolved files, never over the declared
 * strings**: a guard that walked differently would pass files a fingerprint never hashed. `package-freshness.spec.ts`
 * refuses `packages-built.ts` as an input, say, and a declaration of the whole `src/build` directory contains that file
 * without equalling it.
 */
export function inputFiles(target: string, out: string[] = []): string[] {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    return out;
  }
  if (stat.isFile()) return (out.push(repoRelative(target)), out);
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    // Dot files (editor and OS droppings), installed modules and a bundler's compiled config are not sources
    // of this build
    if (!entry.name.startsWith('.') && entry.name !== 'node_modules' && !COMPILED_CONFIG.test(entry.name)) {
      inputFiles(path.join(target, entry.name), out);
    }
  }
  return out;
}

/** Every produced file, including hidden files, metadata, prose and nested modules. */
export function outputFiles(target: string, out: string[] = [], ancestors = new Set<string>()): string[] {
  const stat = fs.statSync(target);
  if (stat.isFile()) return (out.push(repoRelative(target)), out);
  if (!stat.isDirectory()) throw new Error(`Build output is not a regular file or directory: ${target}`);
  const real = fs.realpathSync(target);
  if (ancestors.has(real)) throw new Error(`Build output contains a directory cycle: ${target}`);
  const nested = new Set(ancestors).add(real);
  for (const entry of fs.readdirSync(target)) outputFiles(path.join(target, entry), out, nested);
  return out;
}

/** What stands in for a digest where the file was not there to read — never a hash of nothing */
export const ABSENT = 'absent';

/**
 * How a fingerprint looks at the tree: what a declared target holds, and what a file holds.
 *
 * Both halves together because they are one question, "the tree, as of now": a caller that shared the reads and walked
 * anyway would pay for the walk once per unit.
 */
export interface TreeReader {
  /** The files under a declared target: absolute path in, repo-relative paths out */
  readonly listInputs: (target: string) => string[];
  /** Every produced file: the filters of `inputFiles` never apply to output evidence */
  readonly listOutputs: (target: string) => string[];
  /** One input's bytes: repo-relative path in, `null` for a file that is not there */
  readonly read: (file: string) => Buffer | null;
  /**
   * One input's content digest, or `ABSENT`. Separate from `read` because this is the answer a unit's
   * fingerprint is built from, and it is the same answer for every unit that declares the file — a reader
   * asking about many units at one moment memoises it once and the overlap stops costing anything.
   */
  readonly digest: (file: string) => string;
}

/**
 * The default: look now.
 *
 * `ENOENT` is `null` — a file that goes between the walk and the read is absent, never empty. **Every other error
 * propagates**: `unitStaleReason` catches it and reports `its inputs or outputs could not be read (…)`, so an unreadable
 * tree is a refusal instead of a fresh verdict.
 */
export const readTree: TreeReader = {
  listInputs: (target) => inputFiles(target),
  listOutputs: (target) => outputFiles(target),
  read: (file) => {
    try {
      return fs.readFileSync(repoFile(file));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return null;
    }
  },
  digest: (file) => digestOf(readTree.read(file)),
};

/** A file's content digest, with one word for "not there" so a digest map distinguishes it from empty */
const digestOf = (contents: Buffer | null): string => (contents === null ? ABSENT : cryptoHash('sha256', contents, 'hex'));

/**
 * Directory names whose Markdown is **content**, read or shipped rather than read by a person: a pack's content sources,
 * its help pages, the CLI's templates for a new pack, test input and the document tree.
 */
export const READS_MARKDOWN: ReadonlySet<string> = new Set(['content', 'help', 'templates', 'fixtures', 'docs']);

const GUIDE = 'CLAUDE.md';

/**
 * Prose for whoever opens a directory, and never an input: skipped wherever a unit's inputs are hashed, since guides and
 * READMEs sit inside declared trees and an edit of one changes nothing that is built. **What would make this wrong** is a
 * build that starts to read one of these files' text: what it wrote would then be out of date with nothing to say so.
 */
const isProse = (file: string): boolean => {
  if (!file.endsWith('.md')) return false;
  // A guide is prose wherever it sits, a content tree included
  if (file === GUIDE || file.endsWith(`/${GUIDE}`)) return true;
  return !file.split('/').some((segment) => READS_MARKDOWN.has(segment));
};

/** Whether a file under a unit's inputs is left out of its fingerprint whatever that unit declares */
export const skipsFingerprint = isProse;

/**
 * A content fingerprint of `inputs`: every file's repo-relative path and a digest of its bytes, sorted.
 *
 * It reads every byte rather than comparing each file's size and time with a record of them. The walk stats every path as
 * it is, so what that could save is the reading and hashing (456ms of 661ms over 39.1MB, 2026-09-28), and only in a tree
 * where nothing moved, for a key that takes a file for unchanged when it was written with the same size and time. What
 * pays is to read each distinct file once: see `freshnessSweep`.
 *
 * `collect` receives each file's digest as this walk takes it, so a caller that has to say *which* file moved gets an
 * answer that cannot disagree with the verdict. The returned hash is unaffected.
 *
 * `tree` is where the walk and the bytes come from: now (`readTree`) unless a caller that asks about many units at one
 * moment brings a reading of its own. Injected rather than cached here, because a cache has a lifetime and this function
 * has no business owning one.
 */
export function fingerprintInputs(
  inputs: readonly string[],
  exclude: readonly string[] = [],
  collect?: (file: string, digest: string) => void,
  tree: TreeReader = readTree,
): string {
  const hash = createHash('sha256');
  const excluded = exclude.map(repoRelative);
  const isExcluded = (file: string): boolean => skipsFingerprint(file) || excluded.some((out) => covers(out, file));
  for (const file of [...new Set(inputs.flatMap((target) => tree.listInputs(target)))].sort().filter((f) => !isExcluded(f))) {
    // A hash over each file's digest rather than over its bytes, so a file declared by several units is read and hashed
    // once rather than once per unit. Only a memo makes that saving real, so the digest comes from `tree` (see
    // `freshnessSweep`) and never from a hash taken here
    const digest = tree.digest(file);
    hash.update(`${file}\0${digest}\0`);
    if (collect) collect(file, digest);
  }
  return hash.digest('hex');
}

/**
 * A unit's fingerprint: the paths it declares, and the bytes under its inputs. The paths are in it so a
 * unit that gains or loses a watched directory invalidates itself — and only itself. Hashing the input
 * contents alone would read the new set against the old stamp and call it fresh.
 */
export function fingerprintUnit(unit: BuildUnit, collect?: (file: string, digest: string) => void, tree?: TreeReader): string {
  return (
    createHash('sha256')
      .update(declaredPaths(unit).join('\0'))
      .update('\0')
      // The command, where the unit has one, with the paths rather than with the bytes: it is a property of the unit
      // and not a file under it
      .update(unit.command ?? '')
      .update('\0')
      // A unit's own output is never its own input, however broadly its inputs are declared: one that writes into a tree
      // it reads would otherwise make itself stale wherever its output isn't byte-identical
      .update(fingerprintInputs(unit.inputs, [...unit.outputs, ...(unit.excludes ?? [])], collect, tree))
      .digest('hex')
  );
}

/**
 * The paths a unit declares, sorted and repo-relative — the first thing `fingerprintUnit` hashes.
 *
 * A stamp records it: a unit that gains a watched directory is stale before anything under it has changed, and a report of
 * which *files* differ would answer "none" for it.
 */
export const declaredPaths = (unit: BuildUnit): string[] =>
  [...unit.inputs, ...unit.outputs, ...(unit.excludes ?? [])].map(repoRelative).sort();

/** A unit's fingerprint and the per-file digests it is composed of, from one walk */
export function fingerprintWithDigests(unit: BuildUnit, tree?: TreeReader): { fingerprint: string; files: Record<string, string> } {
  const files: Record<string, string> = {};
  const fingerprint = fingerprintUnit(
    unit,
    (file, digest) => {
      files[file] = digest;
    },
    tree,
  );
  return { fingerprint, files };
}

/** Capture exact output membership and bytes separately from the inputs that produced them. */
export function outputDigests(unit: BuildUnit, tree: TreeReader = readTree): Record<string, string> {
  const files: Record<string, string> = {};
  for (const file of [...new Set(unit.outputs.flatMap((target) => tree.listOutputs(target)))].sort()) {
    const digest = tree.digest(file);
    if (digest === ABSENT) throw new Error(`Build output disappeared while recording it: ${file}`);
    files[file] = digest;
  }
  return files;
}

/** What a stale unit's inputs did, against what a run recorded about them */
export interface InputChanges {
  /** Watched paths this unit has gained and lost — a cause on its own, before any file changes */
  readonly gained: readonly string[];
  readonly lost: readonly string[];
  /** Files under the inputs whose bytes differ from the record */
  readonly changed: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/**
 * Which of `unit`'s inputs differ from what a run recorded, so a report can name them instead of guessing.
 *
 * Pure, over digests taken here and digests handed in, because the same three sets are the answer whether the
 * record came from a stamp on disk or from a test. `changed` is only ever bytes: a file rewritten with the
 * bytes it already had appears in none of these.
 */
export function changedInputs(
  unit: BuildUnit,
  recorded: { files: Record<string, string>; declared: readonly string[] },
  tree?: TreeReader,
): InputChanges {
  const now = fingerprintWithDigests(unit, tree).files;
  const declared = new Set(recorded.declared);
  const wasDeclared = declaredPaths(unit);
  return {
    gained: wasDeclared.filter((declaredPath) => !declared.has(declaredPath)),
    lost: recorded.declared.filter((declaredPath) => !wasDeclared.includes(declaredPath)),
    changed: Object.keys(now)
      .filter((file) => recorded.files[file] !== undefined && recorded.files[file] !== now[file])
      .sort(),
    added: Object.keys(now)
      .filter((file) => recorded.files[file] === undefined)
      .sort(),
    removed: Object.keys(recorded.files)
      .filter((file) => now[file] === undefined)
      .sort(),
  };
}

/**
 * The first input that moved, named, for a report with one line per unit and none beneath it (`staleMessage`).
 *
 * The verb leads because the rows form a column: `changed`, `added` and `removed` line up where a path would
 * not. Empty when there is nothing to name, and the caller keeps its plain reason.
 */
export function firstChange(changes: InputChanges): string {
  const [gained, lost] = [changes.gained[0], changes.lost[0]];
  if (gained !== undefined || lost !== undefined) {
    const rest = changes.gained.length + changes.lost.length - 1;
    return `${gained === undefined ? `lost ${lost!}` : `gained ${gained}`}${rest > 0 ? ` (and ${rest} more)` : ''}`;
  }
  const [first] = [
    ...changes.changed.map((file) => ({ file, how: 'changed' })),
    ...changes.added.map((file) => ({ file, how: 'added' })),
    ...changes.removed.map((file) => ({ file, how: 'removed' })),
  ];
  if (first === undefined) return '';
  const rest = changes.changed.length + changes.added.length + changes.removed.length - 1;
  return `${first.how} ${first.file}${rest > 0 ? ` (and ${rest} more)` : ''}`;
}

export interface StaleUnit {
  readonly workspace: string;
  readonly reason: string;
  /**
   * What moved, when the unit's own stamp recorded enough to say — `firstChange` over `changedInputs`. Separate from
   * `reason`, which is one sentence every stale unit shares, where this is the part that differs.
   */
  readonly moved?: string;
}

/** The ordinary verdict: every other reason `unitStaleReason` gives is about the stamp or the unit's output */
export const INPUTS_CHANGED = 'its inputs changed since the last successful run';

/**
 * What a successful run recorded: `fingerprint` and `outputFiles` are what the verdict compares, the rest says what moved.
 *
 * **Every field is `unknown`, since this is parsed JSON.** Typed as the shapes they ought to be, `declared` and `files`
 * could be handed straight to `changedInputs`, which trusts both. `diffableStamp` is the one place they are narrowed, and
 * these types make the compiler hold every other site to it.
 */
export interface StampRecord {
  readonly workspace?: unknown;
  readonly fingerprint?: unknown;
  readonly takenAt?: unknown;
  readonly builtAt?: unknown;
  readonly declared?: unknown;
  readonly files?: unknown;
  readonly outputFiles?: unknown;
}

/** A stamp as it was written, or undefined when there is none to read — the one place this file is parsed */
export function stampRecord(stamp: string): StampRecord | undefined {
  try {
    return JSON.parse(fs.readFileSync(stamp, 'utf-8')) as StampRecord;
  } catch {
    return undefined; // missing or unreadable: the same as never built
  }
}

/** A stamp narrowed to what a diff may read: the verdict's own string, the two sets it compares, and the run's brackets */
export interface DiffableStamp {
  readonly fingerprint: string;
  readonly declared: readonly string[];
  readonly files: Record<string, string>;
  /** When the run started and finished, where it recorded them — a diagnosis, so absence is not a failure */
  readonly takenAt?: string;
  readonly builtAt?: string;
}

const isDigestMap = (value: unknown): value is Record<string, string> =>
  typeof value === 'object'
  && value !== null
  && !Array.isArray(value)
  && Object.values(value).every((digest) => typeof digest === 'string');

const isPathList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

const recordedTime = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * A stamp as something a diff may read, or why it is not one — **the one place this format is checked**.
 *
 * **There is no format version.** Everything that decides a verdict (`skipsFingerprint`, `declaredPaths`, a unit's
 * `command`, the digest function) is inside what is hashed, so after a change to one the stamps of exactly the units it
 * affects come out *unequal*, never misread.
 *
 * What does need checking is the half a verdict never touches. `declared` and `files` are read back as **data**
 * by `changedInputs`: a digest map whose values are not digests would make it report every file as changed, and a
 * declared set that is not a list would make it throw.
 *
 * One message covers both and names neither, because they are one thing to a caller: what the run recorded about what
 * it read. The first clause is the predicate `unitStaleReason` uses too, so the verdict and the explanation agree. The
 * wording sits after a unit's name, so none of it starts with a subject.
 */
export function diffableStamp(
  record: StampRecord | undefined,
): { readonly stamp: DiffableStamp; readonly undiffable?: undefined } | { readonly stamp?: undefined; readonly undiffable: string } {
  if (typeof record?.fingerprint !== 'string') return { undiffable: 'has not run yet' };
  const { declared, files } = record;
  if (declared === undefined || files === undefined) return { undiffable: 'its last run recorded no per-file digests' };
  if (!isPathList(declared) || !isDigestMap(files)) return { undiffable: 'its record of what it read is in a shape this cannot read' };
  return {
    stamp: {
      fingerprint: record.fingerprint,
      declared,
      files,
      takenAt: recordedTime(record.takenAt),
      builtAt: recordedTime(record.builtAt),
    },
  };
}

/**
 * Why `unit` needs to run, or null when its stamp says a run over exactly these inputs succeeded and left the output
 * that is there. Never throws.
 */
export function unitStaleReason(unit: BuildUnit, stamp: string, tree?: TreeReader): string | null {
  const missing = unit.outputs.filter((output) => !fs.existsSync(output)).map(repoRelative);
  if (missing.length > 0) return `not built (no ${missing.join(', ')})`;
  const record = stampRecord(stamp) ?? {};
  if (
    !diffableStamp(record).stamp
    || !isDigestMap(record.outputFiles)
    || !Object.values(record.outputFiles).every((value) => /^[a-f0-9]{64}$/.test(value))
  ) {
    return 'no stamp — no valid successful input/output record';
  }
  try {
    if (record.fingerprint !== fingerprintUnit(unit, undefined, tree)) return INPUTS_CHANGED;
    return isDeepStrictEqual(record.outputFiles, outputDigests(unit, tree)) ? null : 'its outputs changed since the last successful run';
  } catch (err) {
    return `its inputs or outputs could not be read (${(err as Error).message})`;
  }
}

/**
 * One reading of the tree, shared by every question asked of this sweep.
 *
 * Units overlap (every bundled one reads `packages/apack-host/src`, say), so through a sweep each file is read once and
 * each declared target walked once, however many units declare it. The fingerprints are the same, because what is shared
 * is the looking and not the derivation.
 *
 * **A sweep must not outlive the one question it was made for.** It answers as of its first read of each file, so
 * a sweep kept across time reports a tree that has moved on. Holding an object is what makes that somebody's
 * decision rather than a default they inherit.
 */
export function freshnessSweep(): {
  staleReason: (unit: BuildUnit, stamp: string) => string | null;
  changedInputs: (unit: BuildUnit, recorded: { files: Record<string, string>; declared: readonly string[] }) => InputChanges;
  /** Drop what this sweep remembers under these paths, because something has just written there */
  forget: (paths: readonly string[]) => void;
} {
  const walked = new Map<string, string[]>();
  const outputWalked = new Map<string, string[]>();
  const seen = new Map<string, Buffer | null>();
  const digests = new Map<string, string>();
  const tree: TreeReader = {
    listInputs: (target) => {
      if (!walked.has(target)) walked.set(target, readTree.listInputs(target));
      return walked.get(target)!;
    },
    listOutputs: (target) => {
      if (!outputWalked.has(target)) outputWalked.set(target, readTree.listOutputs(target));
      return outputWalked.get(target)!;
    },
    // `has`, not a truthy check: `null` is an answer — the file was not there when this sweep looked
    read: (file) => {
      if (!seen.has(file)) seen.set(file, readTree.read(file));
      return seen.get(file) ?? null;
    },
    // The digest as well as the bytes, or a file that several units declare would be hashed once for each
    digest: (file) => {
      if (!digests.has(file)) digests.set(file, digestOf(tree.read(file)));
      return digests.get(file)!;
    },
  };
  /**
   * Everything remembered at or under `target`, by prefix rather than by exact key.
   *
   * A caller declares `packages/apack-sdk/dist`; what is memoised are the files inside it and the listing
   * of it, so forgetting the one key it was handed would leave every file under it stale in the maps. The
   * listing goes too — a build that adds or removes a file changes what a walk returns, not only what the
   * files contain.
   *
   * **The maps are not keyed alike.** `walked` and `outputWalked` are keyed on the target as the caller spells it,
   * absolute; `seen` and `digests` on what a listing returns, which is repo-relative with forward slashes. Clearing one
   * key space and not the other would walk the directory again and then answer from the bytes it read before: fresh, over
   * a file that moved (`sweep-forget.spec.ts`).
   */
  const under = (map: Map<string, unknown>, target: string, sep: string): string[] =>
    [...map.keys()].filter((key) => key === target || key.startsWith(`${target}${sep}`));

  return {
    staleReason: (unit, stamp) => unitStaleReason(unit, stamp, tree),
    changedInputs: (unit, recorded) => changedInputs(unit, recorded, tree),
    forget: (paths) => {
      for (const target of paths) {
        const relative = repoRelative(target);
        for (const key of under(walked, target, path.sep)) walked.delete(key);
        for (const key of under(outputWalked, target, path.sep)) outputWalked.delete(key);
        for (const key of under(seen, relative, '/')) seen.delete(key);
        for (const key of under(digests, relative, '/')) digests.delete(key);
      }
    },
  };
}

/** The files a build of these units reads, repo-relative: what a watcher has to see edits to */
export function packageSourceFiles(units: readonly BuildUnit[]): string[] {
  const files = new Set(units.flatMap(({ inputs }) => inputs.flatMap((input) => readTree.listInputs(input))));
  return [...files].filter((file) => !skipsFingerprint(file)).sort();
}

/** Every workspace of `packages:build` that needs building — empty when all of them are up to date */
export function stalePackageUnits(): StaleUnit[] {
  // One reading of the tree across the units: they overlap, and the question is asked of all of them at one moment. The
  // verdict goes through it too, not only the diff: two readings can describe two different trees
  const sweep = freshnessSweep();
  return Object.entries(BUILD_UNITS).flatMap(([workspace, unit]) => {
    const reason = sweep.staleReason(unit, stampFile(workspace));
    // The diff is only for a unit known to be stale, which is about to cost a build
    return reason === null ? [] : [{ workspace, reason, moved: whatMovedUnder(unit, stampFile(workspace), sweep) }];
  });
}

/**
 * What moved under a unit, for a message that has a line to spend on it — or undefined when its stamp cannot say: there is
 * none, or what moved is the unit's output and no input.
 */
function whatMovedUnder(unit: BuildUnit, stamp: string, sweep: ReturnType<typeof freshnessSweep>): string | undefined {
  // Nothing rather than a message: the reason this is a suffix to already says why, and a second sentence
  // repeating it would be the widest part of the line
  const { stamp: recorded } = diffableStamp(stampRecord(stamp));
  if (recorded === undefined) return undefined;
  const moved = firstChange(sweep.changedInputs(unit, recorded));
  return moved === '' ? undefined : moved;
}

export const staleMessage = (stale: readonly StaleUnit[]): string =>
  // One line per unit, which a case pins: a reader counts them against "Rebuilding N of M". So what moved is a
  // suffix rather than a line of its own
  stale.map(({ workspace, reason, moved }) => `  ${workspace}: ${reason}${moved === undefined ? '' : ` — ${moved}`}`).join('\n');

interface LockHolder {
  pid: number;
  label: string;
  startedAt: string;
}

/**
 * Whether the build that took the lock is still running: its pid exists, and it started in this boot.
 *
 * A lock's own `startedAt` bounds it rather than its file's mtime, which is what `@apackdev/host/process-liveness` goes
 * by: an mtime is whatever last touched the file, a recorded `startedAt` is the writer saying when it began.
 */
function holderIsRunning(holder: LockHolder): boolean {
  try {
    process.kill(holder.pid, 0);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EPERM') return false;
  }
  // Pids are recycled: after a reboot a crashed build's lock names whatever took its number
  const startedAt = Date.parse(holder.startedAt);
  return Number.isFinite(startedAt) && startedAt >= Date.now() - os.uptime() * 1000;
}

/**
 * The build running right now, if one is. A reader of the stamps needs this: a unit reads as stale until its
 * build is through, so anything checking freshness while one runs would tell the reader to run the build that
 * is already running.
 */
export function runningPackageBuild(file = LOCK_FILE): { pid: number; label: string; startedAt: string } | undefined {
  const holder = readLock(file);
  return holder && holderIsRunning(holder) ? holder : undefined;
}

/**
 * A build holder as a reader is told about it, which `withBuildLock`'s refusal already words this way.
 * `null` is a lock file whose contents this version cannot read — it says the lock was there and no more.
 */
const describeHolder = (holder: LockHolder | null): string =>
  holder === null ? 'an unreadable lock file' : `pid ${holder.pid} (${holder.label}, started ${holder.startedAt})`;

/**
 * Who rebuilt the packages under a run that had already built them, as `PackagesWentStale` names them.
 *
 * **`waitedFor` is what answers in the ordinary case.** By the time staleness is read the writer has finished, which is
 * what let the reader past `waitForPackageBuild`, so there is no lock left to look at, and what the wait returned is the
 * whole of the evidence.
 *
 * A lock still on disk is a writer that crashed (its record survives and names it), one wedged past the wait's bound, or
 * one that arrived between the wait returning and the stamps being read. Whether it is still running tells them apart.
 *
 * With neither, nothing that takes the build lock did this: it was something that writes `dist` without taking it, an
 * editor, a tool outside it or another session.
 */
export function packageWriter(waitedFor: string | undefined, file = LOCK_FILE): string {
  if (waitedFor !== undefined) {
    return `${waitedFor} held the build lock during this run and released it, so its rebuild is what moved them`;
  }
  if (!fs.existsSync(file)) {
    return (
      'nothing took the build lock, so this was a writer that does not — an editor, a tool outside the '
      + 'lock, or another session in this checkout'
    );
  }
  const holder = readLock(file);
  const running = holder !== null && holderIsRunning(holder);
  return `${describeHolder(holder)} holds the build lock now and ${running ? 'is still running' : 'is gone, having left its lock behind'}`;
}

/** A synchronous pause, for the module-level readers below, which cannot await */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** What a holder's process tree has spent, per process: the wait's one reading of whether it works */
type ReadTreeCpu = (pid: number) => ReadonlyMap<number, number> | undefined;

const readTreeCpuSync: ReadTreeCpu = (pid) => new Map(_treeOf(_listProcessesSync() ?? [], pid).map((each) => [each.pid, each.cpuMs]));

/**
 * Waits while `holder()` names a process and that process keeps working, and answers why it stopped waiting: `released`,
 * or what the holder did not do. What `pollWhileWorking` does, for a caller that cannot await. A new holder is watched from
 * its own start, so one holder's silence is never charged to the next.
 */
function waitWhileHolderWorks(
  holder: () => number | undefined,
  idleMs: number,
  pollMs = LOCK_POLL_MS,
  readTreeCpu: ReadTreeCpu = readTreeCpuSync,
): 'released' | string {
  let watched: number | undefined;
  let before: ReadonlyMap<number, number> = new Map();
  let [added, readAt, workedAt] = [0, 0, 0];
  for (let pid = holder(); pid !== undefined; pid = holder()) {
    const now = Date.now();
    if (pid !== watched || now - readAt >= Math.min(HOLDER_READ_MS, idleMs / 4)) {
      const tree = readTreeCpu(pid) ?? new Map<number, number>();
      if (pid !== watched) [watched, before, added, workedAt] = [pid, tree, 0, now];
      for (const [each, ms] of tree) added += Math.max(0, ms - (before.get(each) ?? 0));
      [before, readAt] = [tree, now];
      if (added >= 1_000) [added, workedAt] = [0, now];
      else if (now - workedAt >= idleMs) return `did no work for ${idleMs / 1000}s`;
    }
    sleepSync(pollMs);
  }
  return 'released';
}

/** A build waited for, and how the wait ended: the lock let go, or its holder gave up on as stalled */
export interface PackageBuildWait {
  readonly holder: LockHolder;
  readonly ended: 'released' | 'stalled';
}

/**
 * Waits for an in-flight package build to finish, and returns the build it waited for and how the wait ended. A reader
 * of the stamps wants this rather than `runningPackageBuild` alone: it turns a report of units that are being rebuilt
 * into the pause it actually is, which is what lets two suites share one checkout.
 *
 * It waits on the lock rather than on the stamps, because only the lock says a build is in progress: a stamp cannot tell
 * "being rebuilt now" from "never built". It returns as soon as the holder is gone, and a holder that does no work for
 * `idleMs` leaves the caller to report staleness rather than hang.
 */
export function waitForPackageBuild({
  idleMs = HOLDER_IDLE_MS,
  pollMs = LOCK_POLL_MS,
  file = LOCK_FILE,
  readTreeCpu,
}: {
  idleMs?: number;
  pollMs?: number;
  file?: string;
  /**
   * Stands in for reading the holder's process tree, for a spec about which holder is followed: whether a real
   * process gets the CPU to read as working is a question of the machine's load, which that spec is not about
   */
  readTreeCpu?: ReadTreeCpu;
} = {}): PackageBuildWait | undefined {
  const holder = runningPackageBuild(file);
  if (!holder) return undefined;
  // Whoever holds it now: a build that hands the lock to another is followed, not mistaken for a stall
  const outcome = waitWhileHolderWorks(() => runningPackageBuild(file)?.pid, idleMs, pollMs, readTreeCpu);
  return { holder, ended: outcome === 'released' ? 'released' : 'stalled' };
}

/**
 * Set to run the specs that read the built packages against an unbuilt tree anyway, knowing they will skip.
 *
 * The refusal is not gated on `CI`: the repository's CI runs only when it is started by hand, so a refusal there would
 * hardly ever fire, and the specs that read the built packages would report green having checked nothing. `npm test`, the
 * chain and each package's `pretest` build them first, so refusing costs those nothing; what it stops is a bare run
 * against an unbuilt tree.
 */
export const ALLOW_UNBUILT = 'APACK_ALLOW_UNBUILT';

/** Why a caller may not proceed on an unbuilt tree, or `null` when it may */
export const unbuiltRefusal = (built: boolean, buildCommand: string, env: NodeJS.ProcessEnv = process.env): string | null =>
  built || env[ALLOW_UNBUILT] === '1'
    ? null
    : `Specs that read the built packages need them built. Run: ${buildCommand}\n`
      + `To run them anyway, knowing they will check nothing: ${ALLOW_UNBUILT}=1`;

/**
 * Whether every build unit's output exists, which a spec that reads the built packages asks before it runs. It refuses
 * when what is there is stale.
 *
 * A suite's `pretest` builds what is stale; this catches a run that went round it (`npx vitest`, a watch run) rather than
 * test output that no longer matches the source beside it. It never builds: that is the pretest's job, in its own process.
 *
 * `buildCommand` is the caller's own way of getting them built, because a message naming another package's
 * command sends the reader somewhere they have no reason to be.
 */
export function packagesBuiltOrRefuse(buildCommand: string): boolean {
  // Another process may be building right now, and what it hasn't finished reads as unbuilt or stale: both checks below
  // would refuse about the race rather than about the code. Waiting is what lets two suites share one checkout
  waitForPackageBuild();
  const built = Object.values(BUILD_UNITS).every((unit) => unit.outputs.every((output) => fs.existsSync(output)));
  const refusal = unbuiltRefusal(built, buildCommand);
  if (refusal !== null) throw new Error(refusal);
  const stale = built ? stalePackageUnits() : [];
  if (stale.length > 0) {
    throw new Error(`The built packages are out of date:\n${staleMessage(stale)}\nRun: ${buildCommand}`);
  }
  return built;
}

/**
 * The lock's holder, or `null` for a file this cannot make a holder out of — absent, unparseable, or parsed
 * into something without the two fields every reader here goes on to use.
 *
 * **The fields are checked, not assumed.** A lock holding anything else would parse into a holder whose `pid` is
 * `undefined`: `holderIsRunning` would read it as not running, so a live writer's lock would be ignored and the reader
 * walk into the race the lock exists to prevent.
 */
function readLock(file: string): LockHolder | null {
  try {
    const held = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<LockHolder> | null;
    if (typeof held?.pid !== 'number' || typeof held.label !== 'string') return null;
    return { pid: held.pid, label: held.label, startedAt: String(held.startedAt ?? '') };
  } catch {
    return null;
  }
}

/**
 * Why this process wants to build, which decides what it does when another build already holds the lock.
 *
 * A `command` is someone asking for a build — `npm run packages:build`, `apack pack build`. It fails at once
 * naming the holder, because the person wants to know, and it builds whether or not the output is already
 * fresh, because they asked for a build.
 *
 * A `freshness` fix is a process that wants the packages *built* and does not care who builds them — a
 * suite's pretest, `ensurePackagesBuilt`. It waits for a live holder rather than failing, and once it has
 * the lock it checks again, because the build it waited for has very likely just done the work. Without
 * that second check the waiting only moves the duplicate build later; without the wait, two processes that
 * both found the same units stale race, and the one that reaches the lock second fails on a lock rather
 * than on anything about the code.
 */
export type BuildIntent = 'command' | 'freshness';

/** Set by `ensurePackagesBuilt` on the builds it spawns, since the intent has to cross a process boundary */
export const BUILD_INTENT_ENV = 'APACK_APP_INTENT';

const intentFromEnv = (): BuildIntent => (process.env[BUILD_INTENT_ENV] === 'freshness' ? 'freshness' : 'command');

export interface BuildLockOptions {
  readonly intent?: BuildIntent;
  /** How long a `freshness` fix waits on a holder doing no work. Injectable so a test can shorten it */
  readonly idleMs?: number;
}

export interface StampedBuildOptions extends BuildLockOptions {
  /** The lock to hold, for a test building a fixture against its own; the repo's by default */
  readonly lock?: string;
}

/**
 * Runs `run` holding the repo's package-build lock, so two builds never clear and rewrite the same
 * output at once. A lock whose process is gone is taken over. A live holder fails at once for a
 * `command` and is waited for by a `freshness` fix (see `BuildIntent`). Written then `link`ed, so a
 * reader never sees a half-written holder and mistakes it for an abandoned lock.
 */
export async function withBuildLock<T>(
  label: string,
  run: () => T | Promise<T>,
  file = LOCK_FILE,
  options: BuildLockOptions = {},
): Promise<T> {
  const intent = options.intent ?? intentFromEnv();
  const idleMs = options.idleMs ?? HOLDER_IDLE_MS;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const pending = `${file}.${process.pid}`;
  /**
   * Removes the lock on the way out, however this process ends. Idempotent, and only ever this process's own.
   *
   * **Node runs no `exit` handler for a signal**, so without these an interrupted `packages:build` would leave its lock
   * for the next arrival to take over, which costs that one the wait and a message about a holder that is gone.
   */
  let released = false;
  const release = (): void => {
    if (released) return;
    released = true;
    process.off('exit', release);
    for (const signal of INTERRUPTS) process.off(signal, onInterrupt);
    // Only if it is still ours: a build that overran a stolen lock must not delete the new holder's
    if (readLock(file)?.pid === process.pid) fs.rmSync(file, { force: true });
  };
  function onInterrupt(signal: NodeJS.Signals): void {
    release();
    // Re-raised so the caller's view of how it ended is the signal rather than a clean exit
    process.kill(process.pid, signal);
  }
  // Registered before the lock exists, not after: a process descheduled between taking it and getting here
  // would be killed by the default disposition and leave it behind — the very thing these are for
  process.once('exit', release);
  for (const signal of INTERRUPTS) process.once(signal, onInterrupt);
  fs.writeFileSync(pending, JSON.stringify({ pid: process.pid, label, startedAt: new Date().toISOString() }));
  try {
    // Why a `freshness` fix stopped waiting on a live holder: `released`, or the stall that ended the wait
    let waited: string | undefined;
    // Counted separately from the loop: a `freshness` fix goes round it many times without taking anything
    // over, and taking over twice is what means the lock is not being released rather than merely held.
    for (let takeovers = 0; ;) {
      try {
        fs.linkSync(pending, file);
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        const holder = readLock(file);
        const live = holder !== null && holderIsRunning(holder);
        // A `freshness` fix waits for as long as the holder works: a holder that stalled is reported
        if (live && intent === 'freshness' && waited === undefined) {
          // Only this holder: one that gives way ends the wait, so the link is tried again before anyone else waits
          waited = waitWhileHolderWorks(() => {
            const now = readLock(file);
            return now !== null && now.pid === holder.pid && holderIsRunning(now) ? now.pid : undefined;
          }, idleMs);
          // Released: the next holder, if one took it meanwhile, is waited for the same way
          if (waited === 'released') {
            waited = undefined;
            continue;
          }
        }
        if (takeovers > 0 || holder === null || live) {
          const who = describeHolder(holder);
          const after = waited !== undefined && waited !== 'released' ? ` after waiting while it ${waited}` : '';
          throw new Error(`another package build holds ${repoRelative(file)}${after}: ${who}. Wait for it to finish, then run this again.`);
        }
        takeovers++;
        fs.rmSync(file, { force: true });
      }
    }
  } finally {
    fs.rmSync(pending, { force: true });
  }
  try {
    return await run();
  } finally {
    release();
  }
}

/**
 * Runs `build` under the lock, between clearing the stamp and writing a new one, so the stamp exists
 * only where a build of exactly these inputs returned. The fingerprint is taken before the build
 * touches anything, so a source edited while it runs is recorded as not built.
 */
export async function stampedBuild(
  label: string,
  unit: BuildUnit,
  stamp: string,
  build: () => void | Promise<void>,
  options: StampedBuildOptions = {},
): Promise<void> {
  const { lock, ...lockOptions } = options;
  const intent = options.intent ?? intentFromEnv();
  await withBuildLock(
    label,
    async () => {
      // A `freshness` fix that waited for the lock asks again now it holds it: the build it waited for was
      // very likely building this same unit, and rebuilding what is already fresh is the duplicate work the
      // wait exists to avoid. A `command` builds regardless — it was asked for a build, not for freshness.
      if (intent === 'freshness' && unitStaleReason(unit, stamp) === null) return;
      // Every `build:package` script stages its tree and renames it into place (`replaceDir`), so its stamp
      // stays readable for the length of the build
      await stampedRun(label, unit, stamp, build, { atomic: true });
    },
    lock,
    { ...lockOptions, intent },
  );
}

export interface StampedUnit {
  readonly label: string;
  readonly unit: BuildUnit;
  readonly stamp: string;
}

/**
 * `run`, and then a stamp for each of these units, which is written only where it returned. It takes no lock:
 * `stampedBuild` holds one round it.
 *
 * Every unit is fingerprinted **before** the run starts: a source edited while it runs is recorded as not done, and a
 * unit read after the run has begun would record what the run wrote into its inputs, and read fresh next time when it
 * isn't.
 */
export async function stampedRunAll(
  units: readonly StampedUnit[],
  run: () => void | Promise<void>,
  /**
   * Whether `run` replaces its outputs by renaming rather than writing over them — see the run below.
   *
   * Several output swaps are not one filesystem transaction. If interrupted between swaps,
   * the retained prior record rejects the partial replacement through its output digests.
   */
  { atomic = false }: { atomic?: boolean } = {},
): Promise<void> {
  const takenAt = new Date().toISOString();
  const taken = units.map(({ label, unit, stamp }) => ({
    label,
    unit,
    stamp,
    declared: declaredPaths(unit),
    ...fingerprintWithDigests(unit),
  }));
  const drop = () => {
    for (const { stamp } of taken) fs.rmSync(stamp, { force: true });
  };
  // Atomic writers may retain the prior record during publication: the digests of the output make a partial replacement
  // stale, even where the inputs are unchanged and the process never reaches the catch below
  if (!atomic) drop();
  try {
    await run();
    const completed = taken.map((record) => ({ ...record, outputFiles: outputDigests(record.unit) }));
    const builtAt = new Date().toISOString();
    for (const { label, stamp, fingerprint, declared, files, outputFiles } of completed) {
      fs.mkdirSync(path.dirname(stamp), { recursive: true });
      fs.writeFileSync(
        stamp,
        `${JSON.stringify({ workspace: label, fingerprint, takenAt, builtAt, declared, files, outputFiles }, null, 2)}\n`,
      );
    }
  } catch (err) {
    drop();
    throw err;
  }
}

/** `stampedRunAll` for one unit */
export async function stampedRun(
  label: string,
  unit: BuildUnit,
  stamp: string,
  run: () => void | Promise<void>,
  options: { atomic?: boolean } = {},
): Promise<void> {
  await stampedRunAll([{ label, unit, stamp }], run, options);
}

/** Every `build:package` script wraps its work in this */
export async function runPackageBuild(workspace: string, build: () => void | Promise<void>): Promise<void> {
  const unit = BUILD_UNITS[workspace];
  if (!unit) throw new Error(`No build unit for ${workspace} in BUILD_UNITS (@apackdev/host/build/packages-built)`);
  await stampedBuild(workspace, unit, stampFile(workspace), build);
}

/**
 * Set by a caller that has already built the packages, so staleness under it is the tree moving
 * mid-run rather than work left to do.
 */
export const PACKAGES_PREBUILT_ENV = 'APACK_PACKAGES_PREBUILT';

/**
 * Thrown where the caller set `PACKAGES_PREBUILT_ENV=1` and a package went stale anyway: something
 * rebuilt or edited it while this run was reading it. Building it again could race that writer over one `dist`.
 */
export class PackagesWentStale extends Error {
  readonly stale: readonly StaleUnit[];
  readonly writer: string;
  constructor(stale: readonly StaleUnit[], writer: string) {
    super(
      `the built packages went stale during a run that had already built them:\n${staleMessage(stale)}\n`
        + `Who rebuilt them: ${writer}.\n`
        + 'Nothing was rebuilt here, because that would race the writer.',
    );
    this.stale = stale;
    this.writer = writer;
  }
}

/** Thrown when the build itself failed, so the caller doesn't report a check error as one */
export class PackagesBuildFailed extends Error {
  readonly status: number;
  readonly workspace?: string;
  constructor(status: number, workspace?: string) {
    super(workspace ? `building ${workspace} failed` : 'npm run packages:build failed');
    this.status = status;
    this.workspace = workspace;
  }
}

/**
 * One workspace's build, as a freshness fix.
 *
 * One at a time, not `packages:build`, which rebuilds every one whenever one is stale. The units are
 * independent: every build resolves the other packages under the source condition (their tsconfigs'
 * `customConditions`, `bundle-package.ts`'s esbuild conditions), so none reads another's dist and no order is
 * implied. The workspace is named explicitly and the cwd is the repo, so this runs the right script even as a
 * workspace's own pretest. `freshness` rather than `command`, because another process may be building this
 * same unit right now and the right answer is to wait for it and then find the work done.
 */
function buildOnePackage(workspace: string): void {
  // npm is a shell script on Windows, which execFile cannot spawn without one
  const windows = process.platform === 'win32';
  try {
    execFileSync(windows ? 'npm.cmd' : 'npm', ['run', 'build:package', '-w', workspace], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      shell: windows,
      env: { ...process.env, [BUILD_INTENT_ENV]: 'freshness' },
    });
  } catch (err) {
    const status = (err as { status?: number }).status;
    throw new PackagesBuildFailed(typeof status === 'number' && status !== 0 ? status : 1, workspace);
  }
}

/**
 * What `ensurePackagesBuilt` does, each injectable **so that a case can reach the refusal below**: its subject is the
 * repo's own packages, and a spec may not make one of them stale, which would race every other suite in the checkout.
 *
 * The wait is one of them because the repo's build lock is shared too: a case that took it would sit behind a
 * concurrent `packages:build` for as long as that worked before any injected answer was asked.
 */
export interface EnsurePackagesOptions {
  /**
   * How it waits for a build already in flight; a case replaces it rather than taking the repo's lock.
   *
   * It returns a description of the holder it waited for, or nothing where no build was running, which is
   * what lets `PackagesWentStale` name the writer.
   */
  readonly wait?: () => string | undefined;
  /** How it learns what is stale */
  readonly stale?: () => StaleUnit[];
  /** How it fixes one; a case asserts the refusal called this for nothing, which is the half that matters */
  readonly build?: (workspace: string) => void;
  /** Where the report goes. Synchronous by default: a message written just before exit must not sit in a pipe */
  readonly report?: (message: string) => void;
}

/** Builds each package that is stale, and nothing when none is */
export function ensurePackagesBuilt({
  wait = () => {
    const waitedFor = waitForPackageBuild();
    return waitedFor && describeHolder(waitedFor.holder);
  },
  stale: staleUnits = stalePackageUnits,
  build = buildOnePackage,
  report = (message: string) => {
    fs.writeSync(2, message);
  },
}: EnsurePackagesOptions = {}): void {
  // Another process may be building them right now — two test suites started together each run this as
  // their pretest. Wait for that build rather than start a second one of the same units. What the wait saw is
  // kept: by the time staleness is read this writer has finished, so it is the only evidence of who it was
  // (`packageWriter`)
  const waitedFor = wait();
  const stale = staleUnits();
  if (stale.length === 0) return;
  // A caller that has already built them is asserting nothing will go stale under it, so staleness here
  // means the tree moved mid-run and whatever this process is about to read is half-written. Building it
  // would race the writer; saying so stops two processes fighting over one dist and reports the real
  // problem instead of the build error it turns into.
  if (process.env[PACKAGES_PREBUILT_ENV] === '1') {
    throw new PackagesWentStale(stale, packageWriter(waitedFor));
  }
  report(`Published packages are out of date:\n${staleMessage(stale)}\nRebuilding ${stale.length} of ${Object.keys(BUILD_UNITS).length}\n`);
  for (const { workspace } of stale) build(workspace);
}
