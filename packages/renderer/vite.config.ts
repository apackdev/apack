import { appBuildOutput, recordBundledPackages } from '../../build/build-metadata.ts';
import { rollupBundledPackages } from '@apackdev/host/build/bundled-packages';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { defineConfig, defaultClientConditions, defaultServerConditions, type Plugin, type Rollup, type ViteDevServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import vueDevTools from 'vite-plugin-vue-devtools';
import { sharedFeModules } from '@apackdev/host/build/shared-deps';
import { devPackFrontendsModule, discoverDevPackFrontends } from '@apackdev/host/build/discover';
import { builtPagePolicy, servedPagePolicy } from './content-security-policy.ts';
import { loadedOnDemand } from './scripts/start-graph.ts';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf-8'));
const packagesRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const rendererSrcDir = fileURLToPath(new URL('./src/', import.meta.url));

/**
 * `virtual:dev-pack-frontends` — the packs whose frontend this window serves from source, and the
 * renderer's own `@/`.
 *
 * **Serving a pack's frontend from source is the whole of what a dev server adds**, and it is what makes a
 * `.vue` edit patch the component: the pack's modules are in the renderer's own graph, so Vite has an
 * accepting importer to stop the update at. A built app has no source to serve, so the map is empty there
 * and every pack's frontend is fetched over `pack://` from the bundle its own `apack pack build` wrote — which
 * is the path a pack takes in production whatever directory it lives in.
 *
 * The map is keyed by pack id and grants no manifest shipping privilege: a pack is in it because its source is on
 * this disk.
 */
function devPackFrontendsPlugin(serving: boolean): Plugin {
  const VIRTUAL_ID = 'virtual:dev-pack-frontends';
  const RESOLVED_VIRTUAL = '\0' + VIRTUAL_ID;
  const packs = serving ? discoverDevPackFrontends(packagesRoot, process.env.APACK_DEV_PACK_DIRS, process.cwd()) : [];
  const virtualContent = devPackFrontendsModule(packs);
  // Those packs' components are in this window's CSS too, and `tailwind.config.ts` is loaded by PostCSS
  // rather than from here, so this is how it is told. **A declaration, not an inference**: it must not read
  // `NODE_ENV` to work out whether a dev server is running (`identity-guard.spec.ts`), and nothing but a
  // serving config writes this.
  process.env.APACK_DEV_PACK_SOURCES = packs.map((pack) => dirname(dirname(dirname(pack.feEntry)))).join(delimiter);
  if (serving) console.log(`[dev-pack-frontends] serving from source: ${packs.map((pack) => pack.id).join(', ') || 'none'}`);

  return {
    name: 'dev-pack-frontends',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (source === VIRTUAL_ID) return RESOLVED_VIRTUAL;

      // The renderer's own `@/`, and only the renderer's: `tsconfig.app.json` maps it to ./src/*. It used to
      // mean "the importer's pack, or the renderer" — a per-importer rule, which is why four bundler configs
      // each had to implement it. Packs name their own modules with `#` subpath imports now, which Node, Vite
      // and esbuild resolve from the pack's own package.json with no help from here.
      if (source.startsWith('@/') && importer) {
        return this.resolve(resolve(rendererSrcDir, source.slice(2)), importer, { skipSelf: true });
      }
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL) return virtualContent;
    },
  };
}

/**
 * The host's shared modules, named to packs by resolution.
 *
 * A pack's frontend has to use *this app's* Vue, SDK and UI kit: two copies of Vue are two reactivity
 * systems and a component that never updates, two copies of the SDK a second, empty registry. So the host
 * serves each of those modules and publishes an import map naming them, and a pack leaves the specifier
 * bare for the browser to resolve here. Resolution doing the sharing is what buys live bindings, and an
 * import of a name the host does not have that fails at link time rather than arriving as `undefined`.
 *
 * **One list, two shapes.** `sharedFeModules` maps every specifier a pack may leave external to the module
 * the host loads for it: the distinct modules become this build's extra entries, and the whole map becomes
 * the document's `imports`. The pack bundler reads the same function, so what a pack leaves bare and what
 * this map names cannot drift apart.
 *
 * **In a build the map names the emitted chunks**, read out of the bundle rather than predicted, with `./`
 * targets because `base` is `./` and a packaged app's document is a `file://` URL.
 *
 * **In dev it names what Vite serves, read out of Vite's own rewrite** of the module below. That is not a
 * shortcut taken over computing them: a module's identity in the browser is its URL, so a target differing
 * by as little as a `?v=` query is a *second copy* of it, and those queries cannot be derived — measured
 * 2026-10-08, this app's deps carried four different `?v=` hashes at once while
 * `depsOptimizer.metadata.optimized` was empty and every URL was live. Transforming the module and reading
 * back the specifiers Vite wrote answers for a pre-bundled dep and a workspace package's `/@fs/…` source
 * alike, and answers with exactly what the renderer's own code imports.
 */
const SHARED_MODULES = sharedFeModules(import.meta.dirname);
/** The distinct modules behind those specifiers — what the host actually has to serve */
const SHARED_ENTRIES = [...new Set(Object.values(SHARED_MODULES))];

/** A rollup input name for a specifier, which is also the chunk's name and so how the bundle is searched */
function entryName(specifier: string): string {
  return `shared-${specifier.replace(/^@/, '').replace(/[^a-zA-Z0-9]+/g, '-')}`;
}

// Two specifiers differing only in punctuation would take one name, and the map would then send one of
// them to the other's chunk. That is the edit this watches for; no current pair collides.
if (new Set(SHARED_ENTRIES.map(entryName)).size !== SHARED_ENTRIES.length) {
  throw new Error('Two shared modules take the same entry name; entryName() has to tell them apart');
}

function hostSharedModulesPlugin(): Plugin {
  /**
   * The module the map is read from in **dev**: transforming it gives back the URLs Vite serves each shared module at,
   * and is how the dep optimizer learns of them. Nothing imports it, so a window loads a shared module only when
   * something needs it. ProseMirror's canonical modules are explicitly included below: discovering them during the
   * first navigation would trigger a reload and interrupt Electron's initial page load.
   */
  const VIRTUAL_ID = 'virtual:host-shared-modules';
  const RESOLVED_VIRTUAL = '\0' + VIRTUAL_ID;
  const indexOf = new Map(SHARED_ENTRIES.map((specifier, i) => [specifier, i]));

  const virtualContent =
    SHARED_ENTRIES.map((specifier, i) => `const __m${i} = () => import(${JSON.stringify(specifier)});`).join('\n') + '\n';

  function mapFromBundle(bundle: Rollup.OutputBundle): Record<string, string> {
    const emitted = new Map<string, string>();
    for (const output of Object.values(bundle)) {
      if (output.type === 'chunk' && output.isEntry) emitted.set(output.name, output.fileName);
    }
    return Object.fromEntries(
      Object.entries(SHARED_MODULES).map(([specifier, module]) => {
        const file = emitted.get(entryName(module));
        if (file === undefined)
          throw new Error(
            `The build emitted no entry chunk for the shared module ${module}; a pack importing ${specifier} would have nothing to resolve to`,
          );
        return [specifier, `./${file}`];
      }),
    );
  }

  /**
   * The stylesheets of the shared modules that the page doesn't have already. A pack's frontend gets such a module by
   * URL from the map, and a stylesheet is no part of what a URL names. Monaco's comes with Monaco.
   */
  function sharedStylesheets(bundle: Rollup.OutputBundle, html: string): string[] {
    const stylesheets = new Set<string>();
    const visited = new Set<string>();
    const visit = (file: string) => {
      const chunk = bundle[file];
      if (chunk?.type !== 'chunk' || visited.has(file)) return;
      visited.add(file);
      chunk.imports.forEach(visit);
      for (const stylesheet of chunk.viteMetadata?.importedCss ?? []) stylesheets.add(stylesheet);
    };
    for (const output of Object.values(bundle)) {
      if (output.type === 'chunk' && output.isEntry && output.name !== entryName('monaco-editor')) visit(output.fileName);
    }
    return [...stylesheets].filter((file) => !html.includes(file));
  }

  /**
   * **Asks again when the pre-bundle moved under it**, which is a recovery rather than a retry-and-hope.
   *
   * Vite throws `ERR_OUTDATED_OPTIMIZED_DEP` when a dep was re-optimised after the answer it is about to
   * give was computed, and its message says what is meant to happen: *"a page reload is going to ask for
   * it."* Every other consumer delegates that to the client — `transformMiddleware` answers 504 so the
   * runtime reloads, `warmupRequest` just returns, because a reload is coming. **The document cannot
   * delegate it**: there is no runtime yet to see a 504, and this request *is* the reload. Serving the page
   * without a map would be worse than failing, since every pack's frontend would then resolve nothing and
   * nothing would say why until someone reloaded by hand.
   *
   * So it waits for the pre-bundle that invalidated the last answer and asks again. Anything that is not
   * that code, the count check below included, still throws on the first go.
   */
  async function mapFromServer(server: ViteDevServer): Promise<Record<string, string>> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await servedMap(server);
      } catch (err) {
        if ((err as { code?: string }).code !== 'ERR_OUTDATED_OPTIMIZED_DEP' || attempt >= 2) throw err;
        const optimizer = server.environments.client.depsOptimizer;
        await optimizer?.scanProcessing;
        await Promise.all((optimizer?.metadata.depInfoList ?? []).map((dep) => dep.processing));
      }
    }
  }

  async function servedMap(server: ViteDevServer): Promise<Record<string, string>> {
    // The specifier itself, not a `/@id/…` URL: unwrapping that prefix is the HTTP middleware's job, and
    // `transformRequest` hands what it is given straight to the resolvers.
    const transformed = await server.transformRequest(VIRTUAL_ID);
    const served = new Map<number, string>();
    for (const [, index, url] of (transformed?.code ?? '').matchAll(/const __m(\d+) = \(\) => import\(["']([^"']+)["']\)/g)) {
      served.set(Number(index), url);
    }
    // Pairing by the variable's own number rather than by position, so this reads what Vite wrote even if
    // it ever reorders. A short answer means the module did not transform, which the map must not paper over.
    if (served.size !== SHARED_ENTRIES.length) {
      throw new Error(
        `Vite rewrote ${served.size} of ${SHARED_ENTRIES.length} shared imports in ${VIRTUAL_ID}; the import map would leave the rest unresolvable`,
      );
    }
    return Object.fromEntries(Object.entries(SHARED_MODULES).map(([specifier, module]) => [specifier, served.get(indexOf.get(module)!)!]));
  }

  return {
    name: 'host-shared-modules',
    enforce: 'pre',
    resolveId(source) {
      if (source === VIRTUAL_ID) return RESOLVED_VIRTUAL;
    },
    load(id) {
      if (id === RESOLVED_VIRTUAL) return virtualContent;
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html, ctx) {
        const imports = ctx.bundle ? mapFromBundle(ctx.bundle) : await mapFromServer(ctx.server!);
        const stylesheets = ctx.bundle ? sharedStylesheets(ctx.bundle, html) : [];
        return [
          // Ahead of everything, because an import map has to be parsed before the first module script that
          // could resolve against it. A popout window loads this same document, so it inherits the map.
          { tag: 'script', attrs: { type: 'importmap' }, children: JSON.stringify({ imports }, null, 2), injectTo: 'head-prepend' },
          ...stylesheets.map((file) => ({ tag: 'link', attrs: { rel: 'stylesheet', href: `./${file}` }, injectTo: 'head' as const })),
        ];
      },
    },
  };
}

/**
 * Gives the page its content security policy (`content-security-policy.ts`): a header from the dev server, and in a
 * built page, which is a file, a `<meta>`.
 *
 * **A checkout's build has a second page, `index.development.html`**, under the policy that lets a pack's dev server in.
 * It is the one a built app loads in the development environment, where `apack pack dev` serves a frontend from
 * source. A packaged app has no such page, and no such environment.
 */
function pagePolicyPlugin(): Plugin {
  const PAGE = 'index.html';
  const importMapOf = (html: string): string => {
    const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)?.[1];
    if (importMap === undefined) throw new Error('The page has no import map for its policy to allow');
    return importMap;
  };
  // Ahead of everything in the head: a policy in the page governs only what comes after it
  const withPolicy = (html: string, policy: string): string =>
    html.replace('<head>', () => `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);

  return {
    name: 'page-policy',
    // After the page's other parts are in place, the import map among them
    enforce: 'post',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const { pathname } = new URL(request.url ?? '/', 'http://page');
        if (pathname !== '/' && pathname !== `/${PAGE}`) return next();
        const source = readFileSync(resolve(import.meta.dirname, PAGE), 'utf-8');
        server.transformIndexHtml(request.url!, source, request.originalUrl).then((html) => {
          response.setHeader('Content-Type', 'text/html');
          response.setHeader('Cache-Control', 'no-cache');
          response.setHeader('Content-Security-Policy', servedPagePolicy(importMapOf(html)));
          response.end(html);
        }, next);
      });
    },
    generateBundle(_options, bundle) {
      const page = bundle[PAGE];
      if (page?.type !== 'asset') throw new Error(`The build emitted no ${PAGE} to give a policy`);
      const html = String(page.source);
      const importMap = importMapOf(html);
      page.source = withPolicy(html, builtPagePolicy(importMap));
      if (process.env.APACK_BUILD_ROOT) return;
      this.emitFile({
        type: 'asset',
        fileName: 'index.development.html',
        source: withPolicy(html, builtPagePolicy(importMap, { development: true })),
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  base: './',
  build: {
    outDir: appBuildOutput('renderer'),
    modulePreload: false,
    rollupOptions: {
      // **Only when building.** Naming `build.rollupOptions.input` also tells the dev server to crawl those
      // entries for dependency discovery in place of index.html, and a bare specifier is not something it
      // can crawl — dev would then discover nothing and pre-bundle nothing.
      ...(command === 'build' && {
        input: {
          index: resolve(import.meta.dirname, 'index.html'),
          ...Object.fromEntries(SHARED_ENTRIES.map((specifier) => [entryName(specifier), specifier])),
        },
        // Each shared module is an entry so that the import map can name it, and what the map promises is
        // its exports. Rollup may otherwise drop an entry's signature when it is also imported internally.
        preserveEntrySignatures: 'exports-only' as const,
        // Monaco's files are named for it, which is how an error of its own is told from the app's (`@apackdev/ui/monaco/errors`)
        output: {
          chunkFileNames: ({ moduleIds }: Rollup.PreRenderedChunk) =>
            `assets/${moduleIds.some((id) => id.includes('/node_modules/monaco-editor/')) ? 'monaco-' : ''}[name]-[hash].js`,
        },
      }),
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    devPackFrontendsPlugin(command === 'serve'),
    hostSharedModulesPlugin(),
    // The code editor, and the languages that colour code in a text
    ...['monaco-editor', 'lowlight'].map(loadedOnDemand),
    vue({
      template: {
        compilerOptions: {
          isCustomElement: (tag) => tag.startsWith('media-'),
        },
      },
    }),
    vueDevTools(),
    pagePolicyPlugin(),
    // What the bundle inlined, for the app's third-party notices (scripts/lib/third-party-notices.ts). Tailwind is
    // named because its preflight reaches the CSS through PostCSS, which no module id records
    rollupBundledPackages((packages) => recordBundledPackages('renderer', packages), {
      fromDir: import.meta.dirname,
      named: ['tailwindcss'],
    }),
  ],
  // Each `?worker` import is a bundle of its own, built with these plugins rather than the ones above: monaco's
  // editor and language workers inline monaco
  worker: {
    plugins: () => [rollupBundledPackages((packages) => recordBundledPackages('renderer', packages), { fromDir: import.meta.dirname })],
  },
  resolve: {
    // Workspace @apackdev/* packages resolve to source (see their package.json exports)
    conditions: ['@apackdev/source', ...defaultClientConditions],
    // Monaco names a worker of its own to fall back on, which would put a second TypeScript in the app
    alias: [{ find: /^ts\.worker\.js$/, replacement: resolve(rendererSrcDir, 'boot/typescript.worker.ts') }],
  },
  ssr: { resolve: { conditions: ['@apackdev/source', ...defaultServerConditions] } },
  optimizeDeps: {
    include: [
      ...SHARED_ENTRIES.filter((module) => module.startsWith('prosemirror-')),
      'monaco-editor',
      'monaco-editor/esm/vs/common/initialize.js',
      'monaco-editor/esm/vs/language/typescript/tsWorker.js',
      'monaco-editor/esm/vs/language/typescript/lib/typescriptServices.js',
      'lucide-vue-next',
      'reka-ui',
      '@vue-flow/core',
      '@vue-flow/background',
      'elkjs/lib/elk.bundled.js',
      '@tiptap/core',
      '@tiptap/vue-3',
      '@tiptap/vue-3/menus',
      '@tiptap/starter-kit',
      '@tiptap/pm/state',
      '@tiptap/pm/view',
      '@tiptap/pm/commands',
      '@tiptap/extension-code',
      '@tiptap/extension-link',
      '@tiptap/extension-table',
      '@tiptap/extension-table-row',
      '@tiptap/extension-table-cell',
      '@tiptap/extension-table-header',
      '@tiptap/extension-task-list',
      '@tiptap/extension-task-item',
      '@tiptap/extension-placeholder',
      '@tiptap/extension-color',
      '@tiptap/extension-highlight',
      '@tiptap/extension-image',
      '@tiptap/extension-code-block',
      '@tiptap/extension-blockquote',
      '@tiptap/extension-paragraph',
      '@tiptap/extension-horizontal-rule',
      '@tiptap/extension-details',
      'tiptap-markdown',
      'lowlight',
      'vue-arrange',
      '@leeoniya/ufuzzy',
      'vidstack/player',
      'vidstack/player/layouts/default',
      'vidstack/player/ui',
    ],
  },
}));
