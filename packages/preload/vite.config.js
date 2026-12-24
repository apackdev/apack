import { appBuildOutput, recordBundledPackages } from '../../build/build-metadata.ts';
import { rollupBundledPackages } from '../apack-host/src/build/bundled-packages.ts';
import { getChromeMajorVersion } from '@app/internal-electron-versions';
import { defaultServerConditions, defineConfig } from 'vite';

export default defineConfig(
  ({ mode }) =>
    /** @type {import('vite').UserConfig} */ ({
      // One file with everything in it: a sandboxed window's preload can load `electron` and no other module
      ssr: {
        noExternal: true,
        external: ['electron'],
        // Workspace @apackdev/* packages resolve to source, as they do for this package's tsconfig: a config reading
        // a different copy from the typecheck beside it is how a stale dist passes both.
        resolve: { conditions: ['@apackdev/source', ...defaultServerConditions] },
      },
      build: {
        ssr: true,
        sourcemap: mode === 'development' ? 'inline' : false,
        outDir: appBuildOutput('preload'),
        target: `chrome${getChromeMajorVersion()}`,
        assetsDir: '.',
        lib: {
          entry: 'src/index.ts',
          formats: ['cjs'],
        },
        rollupOptions: {
          output: {
            // CommonJS, which is what a sandboxed window loads its preload as; the package is `type: module`
            entryFileNames: 'index.cjs',
          },
        },
        emptyOutDir: true,
        reportCompressedSize: false,
      },
      plugins: [
        needsOnlyElectron(),
        handleHotReload(),
        // What the bundle inlined, for the app's third-party notices (scripts/lib/third-party-notices.ts)
        rollupBundledPackages((packages) => recordBundledPackages('preload', packages), { fromDir: import.meta.dirname }),
      ],
    }),
);

/**
 * Fails the build when the bundle would load anything but `electron`, a Node builtin included: in a sandboxed window
 * that throws as the preload starts, and leaves a window with no bridge at all.
 * @return {import('vite').Plugin}
 */
function needsOnlyElectron() {
  return {
    name: '@app/preload-needs-only-electron',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        const others = [...file.imports, ...file.dynamicImports].filter((name) => name !== 'electron');
        if (others.length > 0) this.error(`The preload loads ${others.join(', ')}, which a sandboxed window can't`);
      }
    },
  };
}

/**
 * Implement Electron webview reload when some file was changed
 * @return {import('vite').Plugin}
 */
function handleHotReload() {
  /** @type {import('vite').ViteDevServer|null} */
  let rendererWatchServer = null;

  return {
    name: '@app/preload-process-hot-reload',

    config(config, env) {
      if (env.mode !== 'development') {
        return;
      }

      const rendererWatchServerProvider = config.plugins.find((p) => p.name === '@app/renderer-watch-server-provider');
      if (!rendererWatchServerProvider) {
        throw new Error('Renderer watch server provider not found');
      }

      rendererWatchServer = rendererWatchServerProvider.api.provideRendererWatchServer();

      return {
        build: {
          watch: {},
        },
      };
    },

    writeBundle() {
      if (!rendererWatchServer) {
        return;
      }

      rendererWatchServer.ws.send({
        type: 'full-reload',
      });
    },
  };
}
