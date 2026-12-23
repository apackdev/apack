// The backend half of a pack's bundles, each one esbuild call: the runtime the app loads, and the workers that runtime
// starts in threads and processes of their own.
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { BuildOptions, Plugin } from 'esbuild';
import { APP_ONLY_EXPORTS, HOST_RESOLVED_BINARIES, SHARED_DEPS, sharedInstanceExternals } from '@apackdev/host/build/shared-deps';
import { PACK_FILE, PACK_LAYOUT } from '@apackdev/pack-format';
import { readPackTsconfig } from './pack-tsconfig.ts';

export interface BundleOptions {
  /** Minified and without source maps, as a pack is published */
  release?: boolean;
}

/**
 * The host-provided packages every pack bundle leaves external; the host loader resolves its own singletons.
 *
 * Exported for `tests/build/pack-externals.spec.ts`, which holds these against what the loader actually
 * provides: an external specifier the loader does not resolve is a pack that loads in this checkout, where
 * node_modules sits above it, and fails once installed, where nothing does.
 */
export const HOST_EXTERNALS = [...Object.keys(SHARED_DEPS), ...sharedInstanceExternals()];

/**
 * The esbuild setup both bundles share: CommonJS for Node, the pack's tsconfig, the import guards and the
 * frontend-asset stub. esbuild resolves the pack's own `#` imports itself, since each names the file that is there.
 *
 * Answers the files it read.
 */
async function bundlePackSource(
  packDir: string,
  { release = false }: BundleOptions,
  { plugins = [], ...options }: BuildOptions,
): Promise<string[]> {
  const { build } = await import('esbuild');
  const tsconfig = readPackTsconfig(packDir);
  const { metafile } = await build({
    // What the output's comments and source maps name files from, whichever folder the build was started in
    absWorkingDir: packDir,
    metafile: true,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node24',
    external: [...HOST_EXTERNALS, ...HOST_RESOLVED_BINARIES],
    // Named rather than searched for, so a pack without one doesn't take the tsconfig of a folder above it
    ...(tsconfig ? { tsconfig: tsconfig.files[0] } : { tsconfigRaw: {} }),
    minify: release,
    sourcemap: !release,
    logLevel: 'silent',
    ...options,
    plugins: [rejectHostImportsPlugin(), rejectFrontendPackagesPlugin(), stubFrontendAssetsPlugin(), ...plugins],
  });
  return [...(tsconfig?.files ?? []), ...Object.keys(metafile!.inputs).map((file) => path.resolve(packDir, file))];
}

/**
 * Bundle a pack's backend into dist/runtime/index.cjs: its `pack.ts`, which exports the pack, or for a pack that is
 * declared by an `apack.json` the entry generated from that (src/__generated__/pack-entry.ts), which exports its
 * `registration` and `setCompiledDir`. Host-provided and shared-instance packages stay external: the host loader resolves
 * them to its own singletons, whichever pack the bundle is for. Answers the files it read.
 */
export function bundlePackRuntime(packDir: string, outputDir: string, options: BundleOptions = {}): Promise<string[]> {
  const defined = path.join(packDir, PACK_FILE);
  return bundlePackSource(packDir, options, {
    entryPoints: [fs.existsSync(defined) ? defined : path.join(packDir, 'src', '__generated__', 'pack-entry.ts')],
    outfile: path.join(outputDir, PACK_LAYOUT.runtimeEntry),
  });
}

/**
 * Bundle each `build.workers` entry whole into dist/runtime/workers/<name>.cjs.
 *
 * A worker thread or child process has its own module system, where the host's module bridge and the SDK's and
 * EARS' singletons don't exist, and an installed pack has no node_modules. So nothing is left external but Node's
 * builtins, and an import that only resolves through the bridge is refused here rather than failing when the
 * worker starts. Answers the files it read.
 */
export async function bundlePackWorkers(
  packDir: string,
  outputDir: string,
  workers: Readonly<Record<string, string>>,
  options: BundleOptions = {},
): Promise<string[]> {
  const entries = Object.entries(workers).map(([name, entry]) => [name, path.resolve(packDir, entry)] as const);
  for (const [name, entry] of entries) {
    if (!fs.existsSync(entry)) throw new Error(`Worker "${name}" names ${path.relative(packDir, entry)}, which doesn't exist`);
  }
  return bundlePackSource(packDir, options, {
    entryPoints: Object.fromEntries(entries),
    outdir: path.join(outputDir, PACK_LAYOUT.workersDir),
    outExtension: { '.js': '.cjs' },
    external: [],
    plugins: [rejectBridgedImportsPlugin()],
  });
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const startsWithPackage = (names: readonly string[]) => new RegExp(`^(?:${names.map(escapeRegExp).join('|')})(?:/|$)`);

/** A plugin that fails the bundle on each import matching `filter`, saying why and which file imports it */
function rejectImports(name: string, filter: RegExp, why: (specifier: string) => string): Plugin {
  return {
    name,
    setup(build) {
      build.onResolve({ filter }, ({ path: specifier, importer }) => ({
        errors: [{ text: `${why(specifier)} (imported from ${path.relative(process.cwd(), importer) || importer})` }],
      }));
    },
  };
}

/** Refuses, in a worker bundle, every import that only the host's module bridge resolves */
const rejectBridgedImportsPlugin = (): Plugin =>
  rejectImports(
    'reject-bridged-imports',
    startsWithPackage(['@apackdev', ...HOST_EXTERNALS.filter((name) => !name.endsWith('/*')), ...HOST_RESOLVED_BINARIES]),
    (specifier) =>
      `${specifier} reaches a pack only through the host's module bridge, which a worker doesn't have; a worker bundles what it imports`,
  );

/** The app's private packages, which installed apack doesn't provide to packs, and why a pack may not import each */
export const privatePackageProblem = (specifier: string): string | undefined =>
  !/^@apackdev\/(?:host|pack-format|pack-build)(?:\/|$)/.test(specifier)
    ? undefined
    : `${specifier} is ${specifier.startsWith('@apackdev/host') ? "the app's private host package" : 'a private apack tooling package'}; packs import @apackdev/sdk instead`;

/**
 * Fails the bundle when pack code imports a private apack package or an export only the app loads (`APP_ONLY_EXPORTS`,
 * the elmdb databases): installed apack doesn't provide them to packs, so they would only fail later, at load.
 */
export const rejectHostImportsPlugin = (): Plugin =>
  rejectImports(
    'reject-host-imports',
    new RegExp(`^(?:@apackdev/(?:host|pack-format|pack-build)(?:/.*)?|${Object.keys(APP_ONLY_EXPORTS).map(escapeRegExp).join('|')})$`),
    (specifier) =>
      privatePackageProblem(specifier) ?? `${specifier} is only for the app (${APP_ONLY_EXPORTS[specifier]}); packs can't import it`,
  );

/**
 * Fails the bundle when backend code imports a package the host shares with pack frontends only (`SHARED_DEPS`,
 * `target: 'fe'`: Vue, Tiptap, Reka). Those are host externals, so without this the import would be left for the
 * backend loader, which provides none of them, and the pack would build and then fail as it loads. A component or a
 * style imported by path is a different case, stubbed below, since a definition names one for the renderer.
 */
const rejectFrontendPackagesPlugin = (): Plugin =>
  rejectImports(
    'reject-frontend-packages',
    startsWithPackage(Object.keys(SHARED_DEPS).filter((name) => SHARED_DEPS[name]!.target === 'fe')),
    (specifier) => `${specifier} is only for a pack's frontend; backend code can't import it`,
  );

/**
 * Step and surface definitions reference Vue components and styles for the renderer.
 * The backend runtime never renders them, so they become empty modules.
 */
function stubFrontendAssetsPlugin(): Plugin {
  return {
    name: 'stub-frontend-assets',
    setup(build) {
      build.onResolve({ filter: /\.(vue|css)$/ }, (args) => ({ path: args.path, namespace: 'frontend-stub' }));
      build.onLoad({ filter: /.*/, namespace: 'frontend-stub' }, () => ({ contents: 'module.exports = {};', loader: 'js' }));
    },
  };
}
