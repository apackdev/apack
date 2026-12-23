/**
 * **The dev server is a second context for this plugin, and it can disagree with a build.**
 *
 * `apack pack dev` serves a pack's frontend from `vite.createServer`, where every other spec here builds with
 * `vite.build`. The two give a plugin different `PluginContext`s, and the half that matters now is what Vite
 * does with a specifier the plugin refuses to resolve: a build emits the bare name into the chunk, while a
 * dev server runs `vite:import-analysis` over the served module and rewrites, or rejects, what it can reach.
 * An external that survived the build and not the dev server would be a pack whose frontend loads from
 * `dist` and 500s under `apack pack dev`.
 *
 * The ceiling of this path, worth knowing before reading a result here: the app imports the pack's entry
 * through `pack://`, outside Vite's module graph, so an edit is a `page reload` and never a component
 * update — no importer is in the graph to accept one. A pack whose source is on this disk is served from
 * the renderer's own graph instead, which is what `dev-pack-hmr.integration.spec.ts` holds.
 *
 * In the expensive half because it stands a real Vite dev server up.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { settles } from '@apackdev/sdk/testing/waiting';
import { packDevServerConfig } from '../../src/build/fe-bundler';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { DEV_SERVER_HOST } from '@apackdev/host/packs/dev-server';

/** A host-shared module: the pack must get the app's instance, so the server leaves it for the import map */
const SHARED = '@apackdev/sdk/fe';
/** A name it really exports, so the import under test is one a pack could actually write */
const EXPORTED = 'useShell';

let server: Awaited<ReturnType<typeof import('vite').createServer>>;
let packDir: string;
let entry: string;
let origin: string;

beforeAll(async () => {
  // Realpath'd: on macOS the temp dir is reached through a symlink, and a root that is not the real path puts
  // every file in it outside `server.fs.allow`, which reads as "does the file exist?"
  packDir = fs.realpathSync.native(
    packFixture({
      manifest: { id: 'dev-pack', name: 'Dev' },
      nodeModules: path.join(REPO_ROOT, 'node_modules'),
      files: {
        'src/entry.ts': `export { ${EXPORTED} } from '${SHARED}';\n`,
        // What a build writes, there from an earlier one
        'dist/runtime/fe.js': '',
        '.apack/build/runtime/fe.js': '',
      },
    }),
  );
  entry = path.join(packDir, 'src', 'entry.ts');

  const vite = await import('vite');
  // The config `apack pack dev` serves with, not a copy of it: the first draft of this spec wrote its own and left
  // out `optimizeDeps.exclude`, which put the dep optimizer in the way of evidence about something else.
  // **Listening on a real port, not middlewareMode**, because one of the two answers below is a response
  // body: what the `pack://` handler proxies is an HTTP request, and a middleware is the only hook that runs
  // after `vite:import-analysis`.
  const config = await packDevServerConfig(packDir, entry, undefined);
  server = await vite.createServer({ ...config, logLevel: 'silent', server: { ...config.server, port: 0, strictPort: false } });
  await server.listen();
  const address = server.httpServer!.address();
  origin = `http://${DEV_SERVER_HOST}:${typeof address === 'object' && address !== null ? address.port : 0}`;
});

afterAll(async () => {
  await server?.close();
  fs.rmSync(packDir, { recursive: true, force: true, maxRetries: 10 });
});

// Through the dev environment's own plugin container, which is the context `apack pack dev` puts a pack's frontend through —
// rather than a `/@id/` URL, whose encoding is Vite's business and not what this is about
it('claims a host-shared module and leaves it external', async () => {
  const { pluginContainer } = server.environments.client;

  const resolved = await pluginContainer.resolveId(SHARED, entry);

  expect(resolved?.id, `${SHARED} resolved to nothing, so the plugin never claimed it`).toBe(SHARED);
  expect(resolved?.external, `${SHARED} was resolved into the pack instead of left to the host`).toBeTruthy();
});

// The half the plugin container cannot answer. `vite:import-analysis` rewrites what it serves, and an
// external it rewrites to `/@id/<specifier>` — which the browser resolves against the module's own `pack://`
// URL and asks *this* server for, where nothing can answer it. So the pack's frontend has to arrive naming
// the specifier, for the document's import map to resolve.
it('serves the pack entry with the specifier still bare', async () => {
  // Under the name it has in a build, which is what the app asks for
  const res = await fetch(`${origin}/runtime/fe.js`);
  const code = await res.text();

  expect(res.ok, `the dev server answered ${res.status} for the pack entry`).toBe(true);
  expect(code, `${SHARED} was rewritten to a URL only this server could answer, so the import map never sees it`).not.toContain(
    `/@id/${SHARED}`,
  );
  expect(code).toContain(`"${SHARED}"`);
  expect(code, 'the dev server pre-bundled the shared module, so the pack would get its own copy').not.toContain(
    '/node_modules/.vite/deps/',
  );
});

// A build replaces `dist` while this server runs, which a watch held on it prevents on Windows. And on macOS a watch on
// each file reaches a save when the system's file event service is hours behind; polling is what Vite's watcher falls
// back to without that service, unless it is told otherwise
it('watches each file it serves, and nothing a build writes', async () => {
  const { watcher } = server;
  const saved: string[] = [];
  watcher.on('change', (file) => saved.push(path.relative(packDir, file)));
  const folders = () => Object.keys(watcher.getWatched()).map((folder) => path.relative(packDir, folder));
  // The deepest folder there is, so the ones beside it have been looked at too
  await settles(() => expect(folders()).toContain(path.join('src', 'features', 'memos', 'be')));
  expect(folders().filter((folder) => /^(dist|\.apack)\b/.test(folder))).toEqual([]);
  expect(watcher.options).toMatchObject({ useFsEvents: false, usePolling: false });

  fs.appendFileSync(entry, '// saved\n');
  await settles(() => expect(saved).toContain(path.join('src', 'entry.ts')));
});
