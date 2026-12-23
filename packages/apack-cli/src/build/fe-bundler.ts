// A pack's frontend as Vite compiles it: the bundle `apack pack build` writes, and the dev server `apack pack dev` serves
// it from. Both leave what the host shares for the host to resolve, so a pack and the app run one Vue and one SDK.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { Config as TailwindConfig } from 'tailwindcss';
import type { InlineConfig, Plugin as VitePlugin } from 'vite';
import type { PackManifest } from '@apackdev/pack-format';
import {
  getSharedFeDeps,
  unresolvedSubpathPackages,
  getSdkFeModules,
  getUiFeModules,
  sharedFeModules,
  sharedInstancePackage,
} from '@apackdev/host/build/shared-deps';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { findPackageDirectory } from '@apackdev/host/build/package-directory';
import { PACK_WORK_DIR } from '@apackdev/host/build/pack-workdir';
import { DEV_SERVER_HOST } from '@apackdev/host/packs/dev-server';
import { privatePackageProblem, type BundleOptions } from './be-bundler.ts';

/** What the manifest says about building the pack (`build`): `bundleUi` and `opaqueDeps` are the frontend's */
type PackBuildSettings = PackManifest['build'];

/** The module codegen writes a pack's frontend registration in, relative to the pack */
const FE_ENTRY = path.join('src', '__generated__', 'pack-entry-fe.ts');

/** The pack's frontend entry, or undefined before codegen has written one */
export function findFEEntry(packDir: string): string | undefined {
  const entry = path.join(packDir, FE_ENTRY);
  return fs.existsSync(entry) ? entry : undefined;
}

/**
 * Includes a declared dependency whole rather than tree-shaking it.
 *
 * **Rollup's include pass is what this is about, not the output.** Walking a prebuilt bundle costs most
 * of the frontend phase and removes almost nothing from it: measured on the pack the app ships,
 * 2026-10-08, declaring its one such dependency opaque took `apack pack build` from 23.3s to 20.6s, median
 * of 3 interleaved runs, for 38 KB on an 8.5 MB output. Taking that dependency out of the graph
 * altogether is 18.5s, which is the ceiling this cannot reach — the module still has to be parsed and
 * emitted, because it is what the pack loads at runtime.
 *
 * `moduleSideEffects: 'no-treeshake'` is rollup's own primitive for it, so the module is retained
 * exactly as published. Nothing else changes: every other module is shaken as before, which is what
 * keeps the guarantees that rest on it — `fe-bundler-host-registry.integration.spec.ts`' EARS facade
 * among them.
 */
function opaqueVendorPlugin(deps: readonly string[]): VitePlugin {
  const declares = (source: string) => deps.some((dep) => source === dep || source.startsWith(`${dep}/`));
  return {
    name: 'apack-opaque-deps',
    // Before Vite's own resolver, which would otherwise have answered already
    enforce: 'pre',
    async resolveId(source: string, importer: string | undefined) {
      if (!declares(source)) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return resolved ? { id: resolved.id, moduleSideEffects: 'no-treeshake' } : null;
    },
  };
}

/** Every file under `dir`, at any depth, with this extension */
function filesWith(dir: string, ext: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? filesWith(path.join(dir, entry.name), ext) : entry.name.endsWith(ext) ? [path.join(dir, entry.name)] : [],
    );
}

/**
 * Tailwind content globs for the @apackdev/ui a pack bundles: its build, which is what a pack resolves.
 * Only reached for a pack that set `build.bundleUi`, so anything that leaves Tailwind nothing to read is a
 * build failure — its components are nothing but Tailwind classes, and empty globs would bundle every
 * one of them unstyled, with no error. An unresolvable package and a package whose build is missing are
 * the same fault to the pack author: what they get is an unstyled app.
 */
function uiTailwindContent(packDir: string): string[] {
  const uiDir = uiPackageDir(packDir);
  if (!uiDir) {
    throw new Error(
      `This pack sets build.bundleUi, but @apackdev/ui can't be resolved from ${packDir}, so Tailwind would generate none of its components' classes.`,
    );
  }
  const built = path.join(uiDir, 'dist');
  const content = path.join(built, '**/*.js');
  // Tailwind reads class names out of the built modules and silently generates nothing when it finds no
  // file to read — so check for what the glob actually matches, not merely that the directory is non-empty
  if (!fs.existsSync(built) || filesWith(built, '.js').length === 0) {
    throw new Error(
      `This pack sets build.bundleUi, but @apackdev/ui has no built modules at ${content}, so Tailwind would generate none of its components' classes. Build the packages first: npm run packages:ensure`,
    );
  }
  return [content];
}

/** A pack's @apackdev/ui, which is what depends on tiptap and may hold its own nested copy */
function uiPackageDir(packDir: string): string | undefined {
  return findPackageDirectory(packDir, '@apackdev/ui');
}

/**
 * The directories whose installs own the shared packages, in the order they are tried: the pack, then its
 * `@apackdev/ui` — which is what actually depends on tiptap and may hold its own nested copy.
 *
 * **Every consumer of the shared list resolves from the same two.** They are what makes the tiptap and
 * ProseMirror subpaths resolvable at all for a pack that does not depend on tiptap directly, so a consumer
 * passing only the pack dir gets a *shorter* list and no error — and two consumers with different lists is
 * one externalising a specifier the other does not know about.
 */
function sharedResolveDirs(packDir: string): string[] {
  return [packDir, uiPackageDir(packDir)].filter((dir): dir is string => dir !== undefined);
}

/** Every specifier this pack leaves for the host to resolve, which is the shared list minus its opt-out */
function packSharedSpecifiers(packDir: string, build: PackBuildSettings): string[] {
  return Object.keys(sharedFeModules(...sharedResolveDirs(packDir))).filter(
    (specifier) => !(build?.bundleUi && /^@apackdev\/ui(\/|$)/.test(specifier)),
  );
}

/**
 * The file a module is, as the disk spells it, or undefined when it is none: for telling whether two names are one file.
 * Vite's ids have `/` between folders on every system, and on Windows keep the short name or the case a folder was given in.
 */
function moduleFile(id: string): string | undefined {
  const file = id.split('?')[0]!;
  return fs.existsSync(file) ? fs.realpathSync.native(file) : undefined;
}

export function packExternalsPlugin(packDir: string, build: PackBuildSettings): VitePlugin {
  const bundleUi = build?.bundleUi === true;
  const resolveFrom = sharedResolveDirs(packDir);
  const feDeps = getSharedFeDeps(...resolveFrom);
  // A bundleUi pack imports ProseMirror and tiptap's Vue menus through the shared subpaths. If they
  // resolve to nothing the pack inlines its own copy and the app ends up with two ProseMirror
  // instances, which fails at runtime in ways that do not point here — so fail now, naming them.
  if (bundleUi) {
    const unresolved = unresolvedSubpathPackages(...resolveFrom);
    if (unresolved.length > 0) {
      throw new Error(
        `This pack sets build.bundleUi, but ${unresolved.join(' and ')} cannot be resolved from ${packDir}, so the pack would bundle its own ProseMirror instead of sharing the app's. Install ${unresolved.length > 1 ? 'them' : 'it'} in the pack.`,
      );
    }
  }
  const sdkModules = getSdkFeModules();
  // @apackdev/ui comes from the host like the SDK modules, unless the pack bundles all of it
  const uiModules = bundleUi ? {} : getUiFeModules(packDir);

  // SDK modules resolve through Vite (this.resolve), as every other import of the pack does
  const packImporter = path.join(packDir, 'package.json');
  type ResolveContext = {
    resolve: (
      source: string,
      importer?: string,
      options?: { skipSelf?: boolean },
    ) => Promise<{ id: string; external?: boolean | string } | null>;
  };
  async function resolveSdkFile(ctx: ResolveContext, specifier: string): Promise<string | undefined> {
    const resolved = await ctx.resolve(specifier, packImporter, { skipSelf: true });
    return resolved && !resolved.external ? moduleFile(resolved.id) : undefined;
  }

  // The SDK's host bindings (bindHost, bindFeHost). A shared SDK module is left external and so is the
  // host's own copy, which has an app bound; an inlined copy has nothing bound, so any inlined module
  // reaching the app throws "No host is bound".
  async function resolveHostBindingPaths(ctx: ResolveContext): Promise<string[]> {
    const runtimeIndex = await resolveSdkFile(ctx, '@apackdev/sdk/runtime');
    if (!runtimeIndex) return [];
    return ['host-runtime', 'backend-port', 'fe-host']
      .map((name) => path.join(path.dirname(runtimeIndex), `${name}.js`))
      .map(moduleFile)
      .filter((file) => file !== undefined);
  }

  // SDK modules the host shares, by file. A bundled SDK module can import one of these barrels
  // by relative path (e.g. '../designations/index.js'); that import must get the host proxy too,
  // not an inlined copy.
  let sharedModuleFiles: Promise<{ sdkRoot: string; bySpecifier: Map<string, string> } | null> | undefined;
  function getSharedModuleFiles(ctx: ResolveContext) {
    sharedModuleFiles ??= (async () => {
      const manifest = await resolveSdkFile(ctx, '@apackdev/sdk/package.json');
      if (!manifest) return null;
      const bySpecifier = new Map<string, string>();
      for (const specifier of Object.keys(sdkModules)) {
        const file = await resolveSdkFile(ctx, specifier);
        if (file) bySpecifier.set(file, specifier);
      }
      return { sdkRoot: path.dirname(manifest), bySpecifier };
    })();
    return sharedModuleFiles;
  }

  return {
    name: 'pack-externals',
    enforce: 'pre',

    async generateBundle(_options, bundle) {
      const packRoot = fs.realpathSync.native(packDir);
      const fromPack = (id: string) => {
        const file = path.relative(packRoot, moduleFile(id) ?? id);
        return file.split(path.sep).join('/');
      };
      const imported = new Set(Object.values(bundle).flatMap((out) => (out.type === 'chunk' ? out.imports : [])));
      for (const [specifier, { loadedBy }] of Object.entries(feDeps)) {
        if (loadedBy === undefined || !imported.has(specifier)) continue;
        const importers = this.getModuleInfo(specifier)?.importers.map(fromPack) ?? [];
        this.error(
          `${importers.join(' and ')} imports ${specifier}, which would load as a window starts. Import only its types, and get the rest from ${loadedBy}.`,
        );
      }

      // Only code that survives tree-shaking matters (e.g. generated files re-export BE modules)
      const bindings = await resolveHostBindingPaths(this);
      const isBinding = (id: string) => bindings.some((file) => path.basename(file) === path.basename(id) && file === moduleFile(id));
      const hostId = Object.values(bundle)
        .flatMap((out) => (out.type === 'chunk' ? Object.entries(out.modules) : []))
        .find(([id, { renderedLength }]) => renderedLength > 0 && isBinding(id))?.[0];
      if (!hostId) return;
      const sdkRoot = path.dirname(path.dirname(hostId));

      // Walk importers back to the first pack-owned module to name the offending import
      const chain = [hostId];
      const seen = new Set(chain);
      let current = hostId;
      while (current.startsWith(sdkRoot)) {
        const next = this.getModuleInfo(current)?.importers.find((i) => !seen.has(i));
        if (!next) break;
        chain.push(next);
        seen.add(next);
        current = next;
      }
      const rel = (id: string) => (id.startsWith(sdkRoot) ? `@apackdev/sdk${id.slice(sdkRoot.length)}` : fromPack(id));

      this.error(
        'Pack FE code inlines an @apackdev/sdk module that reaches the app through its host binding, '
          + 'which would fail at runtime with "No host is bound".\n'
          + `  Import chain: ${chain.reverse().map(rel).join(' → ')}\n`
          + `  Only these SDK modules are shared with the host in the renderer: ${Object.keys(sdkModules).join(', ')}.\n`
          + '  Import from one of those instead, or add the module to SDK_FE_MODULES in @apackdev/host/build/shared-deps.',
      );
    },

    async resolveId(source, importer, options) {
      // A bundled SDK module can reach a shared barrel by relative path ('../designations/index.js'). That
      // import is the shared module under another name, so it leaves the bundle under the name the host
      // publishes rather than being inlined beside it.
      const shared = source.startsWith('.') && importer ? await getSharedModuleFiles(this) : null;
      if (shared) {
        if (moduleFile(importer!)?.startsWith(shared.sdkRoot + path.sep)) {
          const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
          const file = resolved && !resolved.external ? moduleFile(resolved.id) : undefined;
          const specifier = file && shared.bySpecifier.get(file);
          if (specifier) return { id: specifier, external: true };
        }
      }
      // **Left for the host to resolve.** The bundle keeps the bare specifier and the document's import map
      // names the host's module (`hostSharedModulesPlugin`, the renderer's Vite config). Leaving it alone is
      // the whole mechanism: the pack gets live bindings, and an import of a name this apack does not
      // have fails when the module links, naming the export, rather than arriving as `undefined`.
      if (feDeps[source] || sdkModules[source] || uiModules[source]) {
        return { id: source, external: true };
      }
      // A pack without @apackdev/ui installed gets an empty proxy list, which is right until it imports
      // one: the import would be bundled instead of taken from the host, and every component in it
      // would fail at load with no sign of why. A pack that means to carry its own sets build.bundleUi.
      if (!bundleUi && /^@apackdev\/ui(\/|$)/.test(source)) {
        throw new Error(
          `This pack imports ${source}, but @apackdev/ui can't be resolved from ${packDir}, so there is nothing to take from the host. Install @apackdev/ui in the pack, or set build.bundleUi to carry your own copy.`,
        );
      }
      // Reached only by an `@apackdev/sdk` subpath outside SDK_FE_MODULES, which a pack frontend inlines. From the
      // pack rather than the importing module, so it lands on the pack's own SDK. What that SDK module imports in turn
      // (`@elmdb/ears`, behind `@apackdev/sdk/ears`) resolves from the SDK, as Node would, wherever npm put it
      if (sharedInstancePackage(source)) return this.resolve(source, packImporter, { ...options, skipSelf: true });
    },
  };
}

/**
 * **Keeps an external specifier bare in what a dev server sends.**
 *
 * `vite:import-analysis` rewrites the imports of every module it serves, and an import the resolvers left
 * external it rewrites to `/@id/<specifier>` — its own convention for "ask this server for it". Here that is
 * the wrong answer twice over: the browser resolves it against the module's own URL, so the
 * request comes back to *this* server, which left the specifier external and has nothing to serve for it. The
 * pack's frontend then fails to load, where leaving the name alone resolves it through the document's import
 * map to the host's module. A build has no such rewrite and emits the bare name already, so this is what
 * makes `apack pack dev` agree with `apack pack build`.
 *
 * **It has to be a middleware, not a `transform`.** Vite appends `importAnalysisPlugin` after the user's
 * `post` plugins, so no hook runs after the rewrite; the only place left is the response. That is also the
 * path that matters — the app's page imports the pack from this server (`developmentBaseUrl`), so what
 * the browser links against is this body, not a `transformRequest` result.
 *
 * `normalizeResolvedIdToUrl` is the code it undoes: an id that is not already `.`- or `/`-prefixed and is
 * not an `isExternalUrl` is wrapped, and a bare specifier can be neither.
 */
function keepExternalsBarePlugin(packDir: string, build: PackBuildSettings): VitePlugin {
  // **Padded to the same length**, which is why the replacement is not simply the specifier. `send` appends
  // an inline sourcemap computed against the body this then edits, so a shorter line would leave every
  // mapping after the edit on it claiming a column 5 to the right of where it now is. Whitespace before a
  // module specifier is legal wherever one appears, so the padding costs nothing and the map stays exact.
  //
  // Longest first, so `@apackdev/ui/design/Button` is unwrapped before a prefix of it could be.
  const wrapped = packSharedSpecifiers(packDir, build)
    .map((specifier) => [`"/@id/${specifier}"`, `${' '.repeat('/@id/'.length)}"${specifier}"`] as const)
    .sort((a, b) => b[0].length - a[0].length);

  return {
    name: 'pack-externals-stay-bare',
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        const end = res.end.bind(res);
        // Patched per request rather than once, because `res` is a new object each time
        res.end = function patched(this: unknown, chunk?: unknown, ...rest: unknown[]) {
          const type = String(res.getHeader('Content-Type') ?? '');
          if (typeof chunk === 'string' && type.includes('javascript')) {
            let body = chunk;
            for (const [from, to] of wrapped) body = body.split(from).join(to);
            if (body !== chunk) {
              // Length-preserving by construction (see `wrapped`), so nothing already sent about the size
              // of this body has gone stale. Asserted rather than assumed: a replacement that stopped
              // preserving it would otherwise truncate the module against a Content-Length set upstream.
              if (body.length !== chunk.length)
                throw new Error(
                  `pack-externals-stay-bare changed a response's length (${chunk.length} to ${body.length}); the sourcemap Vite appended no longer lines up`,
                );
              return (end as (c: unknown, ...r: unknown[]) => unknown)(body, ...rest);
            }
          }
          return (end as (c: unknown, ...r: unknown[]) => unknown)(chunk, ...rest);
        } as typeof res.end;
        next();
      });
    },
  };
}

/** The first port `apack pack dev` asks for, and the one above it while that is taken */
const DEV_SERVER_PORT = 5199;

/**
 * The dev server `apack pack dev` serves a pack's frontend from.
 *
 * Here rather than inline in the command, so a spec can drive the same server the command does. It is one
 * declaration with two readers for a reason: the first spec to stand a dev server up wrote its own config, left
 * out `optimizeDeps.exclude`, and spent its evidence on a dep optimizer the real server never reaches.
 *
 * `optimizeDeps.exclude` is what keeps the host-shared packages out of the pre-bundle: this server leaves
 * them external for the document's import map, so the pack never loads one from here — pre-bundling them
 * would spend the work and, if anything did reach the pre-bundle, hand the pack a second copy. No
 * `resolve.conditions`, deliberately: a pack resolves the `@apackdev` packages' `dist`, as its bundles do.
 */
export async function packDevServerConfig(
  root: string,
  feEntry: string,
  build: PackBuildSettings,
  port = DEV_SERVER_PORT,
): Promise<InlineConfig> {
  const vue = (await import('@vitejs/plugin-vue')).default;
  const entryUrl = `/${path.relative(root, feEntry).split(path.sep).join('/')}`;
  return {
    root,
    configFile: false,
    plugins: [
      packExternalsPlugin(root, build),
      keepExternalsBarePlugin(root, build),
      vue(),
      {
        name: 'pack-entry-redirect',
        configureServer(srv) {
          srv.middlewares.use((req, _res, next) => {
            if (req.url === '/runtime/fe.js' || req.url === '/dist/fe.js' || req.url === '/@id/fe') {
              req.url = entryUrl;
            }
            next();
          });
        },
      },
    ],
    server: {
      host: DEV_SERVER_HOST,
      port,
      strictPort: false,
      cors: true,
      hmr: { protocol: 'ws', host: DEV_SERVER_HOST },
      watch: {
        // A build stages its output in the one and renames it over the other, which a watch held there prevents on Windows
        ignored: (file) => [PACK_WORK_DIR, 'dist'].includes(path.relative(root, file).split(path.sep)[0]!),
        // A watch on each file, which reaches a save on macOS when its file event service is hours behind. Without the
        // second, giving up the first means polling
        useFsEvents: false,
        usePolling: false,
      },
    },
    logLevel: 'info',
    optimizeDeps: { exclude: packSharedSpecifiers(root, build) },
  };
}

/**
 * What the dev server was configured from, as text to compare: a server started from other text has to be started again.
 * An edit to a source file isn't in it, since Vite follows those itself.
 */
export function packDevServerInputs(root: string, build: PackBuildSettings): string {
  const directories = sharedResolveDirs(root);
  return JSON.stringify([build?.bundleUi === true, findFEEntry(root), directories, sharedFeModules(...directories)]);
}

/**
 * The app's theme, which @apackdev/ui carries as a Tailwind preset: its colours are variables the window sets, so a
 * pack's classes follow the theme its window is in. A pack that doesn't depend on @apackdev/ui has Tailwind's own.
 */
async function appTheme(packDir: string): Promise<Partial<TailwindConfig>[]> {
  let preset: string;
  try {
    preset = createRequire(path.join(packDir, 'package.json')).resolve('@apackdev/ui/tailwind-preset');
  } catch {
    return [];
  }
  const { uiTailwindPreset } = (await import(pathToFileURL(preset).href)) as { uiTailwindPreset: Partial<TailwindConfig> };
  return [uiTailwindPreset];
}

type TailwindContent = Extract<TailwindConfig['content'], { files: unknown }>;

/** A pack's own Tailwind config, with its `content` in the form more files can be added to */
async function packTailwindConfig(file: string): Promise<TailwindConfig & { content: TailwindContent }> {
  const loadConfig = (await import('tailwindcss/loadConfig.js')).default;
  let config: TailwindConfig;
  try {
    config = loadConfig(file);
  } catch (err) {
    throw new Error(`${path.basename(file)} couldn't be loaded: ${errorMessage(err)}`);
  }
  const content = Array.isArray(config.content) ? { files: config.content } : config.content;
  if (!Array.isArray(content?.files)) {
    throw new Error(
      `${path.basename(file)} must set \`content\` to an array of globs or to { files: [...] }, or Tailwind has no file to read this pack's classes from; got ${JSON.stringify(config.content)}`,
    );
  }
  return { ...config, content };
}

/** A PostCSS plugin as Vite's `css.postcss.plugins` takes one */
type PostcssPlugin = NonNullable<Exclude<NonNullable<NonNullable<InlineConfig['css']>['postcss']>, string>['plugins']>[number];

/**
 * PostCSS plugins for the pack's CSS: Tailwind with the app's theme, over the pack's own config if it has one,
 * otherwise over `src/`. A pack that bundles @apackdev/ui also generates the classes its components use.
 *
 * Nothing here fails quietly. The bundle it produces either has the pack's styles or it doesn't, and
 * an unstyled bundle with no message is the worst outcome — it looks like a successful build and the
 * cause is invisible at runtime. So:
 *
 * - **Hard failure** when the pack demonstrably relies on Tailwind: it ships a `tailwind.config`, or
 *   it sets `build.bundleUi` (every @apackdev/ui component is Tailwind classes, so without Tailwind that
 *   bundle is *guaranteed* unstyled). A broken or unexpected config is always a hard failure — the
 *   pack wrote it, and reverting to the generated default would silently drop its theme.
 * - **Warning** when the pack gives no such signal and Tailwind can't load: it may use no Tailwind
 *   classes at all, and a toolchain problem shouldn't stop it building. The reason is still printed,
 *   together with what the bundle is missing.
 */
async function tailwindPostcssPlugins(packDir: string, bundleUi: boolean): Promise<PostcssPlugin[]> {
  const packTwConfig = [path.join(packDir, 'tailwind.config.ts'), path.join(packDir, 'tailwind.config.js')].find((f) => fs.existsSync(f));
  // Why a failure to load Tailwind can't be shrugged off for this pack, if it can't
  const needsTailwind = packTwConfig
    ? `This pack has ${path.basename(packTwConfig)}`
    : bundleUi
      ? 'This pack sets build.bundleUi, so it bundles @apackdev/ui, whose components are Tailwind classes'
      : undefined;

  let tailwindcss: typeof import('tailwindcss');
  let autoprefixer: typeof import('autoprefixer');
  try {
    tailwindcss = (await import('tailwindcss')).default;
    autoprefixer = (await import('autoprefixer')).default;
  } catch (err) {
    const reason = `Tailwind CSS couldn't be loaded: ${errorMessage(err)}`;
    if (needsTailwind) {
      throw new Error(`${reason}\n  ${needsTailwind}, so the bundle would have no styles at all. Install tailwindcss and autoprefixer.`);
    }
    console.warn(
      `! FE bundle: ${reason}\n  The bundle is built without Tailwind, so any Tailwind classes in this pack's templates get no styles.`,
    );
    return [];
  }

  const uiContent = bundleUi ? uiTailwindContent(packDir) : [];
  const own = packTwConfig
    ? await packTailwindConfig(packTwConfig)
    : { content: { files: [path.join(packDir, 'src/**/*.{vue,js,ts,jsx,tsx}')] }, presets: undefined };
  // The app's theme comes first, so what the pack writes in its own config wins over it. No list at all leaves
  // Tailwind's own theme, which an empty one would take away.
  const presets = [...(await appTheme(packDir)), ...(own.presets ?? [])];
  const config: TailwindConfig = {
    ...own,
    content: { ...own.content, files: [...own.content.files, ...uiContent] },
    presets: presets.length > 0 ? presets : own.presets,
  };
  const plugins: PostcssPlugin[] = [tailwindcss(config), autoprefixer()];
  // Tailwind names the config file as an input only when it is the one that loads it
  if (packTwConfig) {
    plugins.push({
      postcssPlugin: 'apack-tailwind-config',
      Once: (root, { result }) =>
        void result.messages.push({
          type: 'dependency',
          plugin: 'apack-tailwind-config',
          file: packTwConfig,
          parent: root.source?.input.file,
        }),
    });
  }
  return plugins;
}

export interface BundleFEOptions extends BundleOptions {
  packDir: string;
  /** Where `fe.js`, its chunks and `fe.css` go */
  outputDir: string;
  entryPoint: string;
  build: PackBuildSettings;
}

/** `@tailwind utilities` added to the entry, so Tailwind writes the classes it finds in the pack's templates */
function tailwindInjectPlugin(): VitePlugin {
  const id = '\0virtual:tailwind-utils.css';
  return {
    name: 'tailwind-inject',
    resolveId: (source) => (source === 'virtual:tailwind-utils.css' ? id : undefined),
    load: (source) => (source === id ? '@tailwind utilities;' : undefined),
    transform(code, module) {
      if (!this.getModuleInfo(module)?.isEntry) return undefined;
      return { code: `import 'virtual:tailwind-utils.css';${code}`, map: null };
    },
  };
}

/** Private apack packages aren't provided to packs; they import @apackdev/sdk */
const rejectPrivatePackagesPlugin: VitePlugin = {
  name: 'reject-host-imports',
  enforce: 'pre',
  resolveId(id, importer) {
    const problem = privatePackageProblem(id);
    if (problem) this.error(`${problem}${importer ? ` (imported from ${importer})` : ''}`);
    return null;
  },
};

/** Hands over every file a bundle was made of: its modules, what the stylesheets import and Tailwind read, and its assets */
function reportReadsPlugin(packDir: string, report: (files: readonly string[]) => void): VitePlugin {
  return {
    name: 'apack-build-reads',
    generateBundle(_options, bundle) {
      const assets = Object.values(bundle).flatMap((output) => (output.type === 'asset' ? output.originalFileNames : []));
      // A module id says which part of its file it is in a query, and an asset is named from the pack
      report([...this.getWatchFiles().map((id) => id.replace(/\?.*$/, '')), ...assets.map((file) => path.resolve(packDir, file))]);
    },
  };
}

/**
 * Bundles the pack's frontend into `outputDir`: `fe.js` with a chunk per dynamic import, and one stylesheet. Answers the
 * files it read.
 */
export async function bundlePackFE({ packDir, outputDir, entryPoint, build, release = false }: BundleFEOptions): Promise<string[]> {
  const vite = await import('vite');
  const vue = (await import('@vitejs/plugin-vue')).default;
  const opaque = build?.opaqueDeps ?? [];
  const read: string[] = [];
  // First: a pack that bundles @apackdev/ui and hasn't installed it is told so, before what follows from that
  const postcssPlugins = await tailwindPostcssPlugins(packDir, build?.bundleUi === true);
  await vite.build({
    root: packDir,
    configFile: false,
    plugins: [
      rejectPrivatePackagesPlugin,
      tailwindInjectPlugin(),
      packExternalsPlugin(packDir, build),
      ...(opaque.length > 0 ? [opaqueVendorPlugin(opaque)] : []),
      vue(),
      reportReadsPlugin(packDir, (files) => read.push(...files)),
    ],
    css: { postcss: { plugins: postcssPlugins } },
    resolve: {
      // No alias map: a pack names its own modules with `#` subpath imports, which Vite resolves from the
      // pack's own `package.json` — extensionless included, and from inside another package's build graph.
      // A pack's `compilerOptions.paths` is TypeScript's business and no longer this build's.
      conditions: [...vite.defaultClientConditions],
    },
    build: {
      lib: { entry: entryPoint, formats: ['es'], fileName: 'fe' },
      outDir: outputDir,
      emptyOutDir: false,
      sourcemap: !release,
      minify: release,
      target: 'es2024',
      cssCodeSplit: false,
      rollupOptions: {
        /**
         * **Not `false`, however tempting the saving.** This walk is the phase's whole cost — 6.1s of its
         * 12.8s of CPU, against 0.3s compiling every SFC — so turning it off for the non-release build
         * measures -19% (2026-10-08; the profile and the A/B are in `docs/archive/references/pipeline-lessons.md`).
         *
         * What fails is `fe-bundler-host-registry.integration.spec.ts`, and the reason reaches every pack:
         * a pack's `#generated/ears` pairs the EARS constants with a `#__PURE__`-annotated `defineEars()` call, so
         * without the shake a frontend importing only a constant carries that call into the renderer and
         * runs it. Off is a divergence in what *executes* between a dev build and a release, and the dev
         * build is the one that spec and the E2E suite cover.
         */
        treeshake: { propertyReadSideEffects: false },
      },
    },
    logLevel: 'warn',
  });
  return read;
}
