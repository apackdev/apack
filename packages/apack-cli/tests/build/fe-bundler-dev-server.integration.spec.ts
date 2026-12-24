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
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import type { HotPayload } from 'vite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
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
/** A module of a linked package, which is outside the pack and so outside the server's root */
let linked: string;
let origin: string;
/** The text of the two, by file */
const sources = new Map<string, string>();

beforeAll(async () => {
  linked = path.join(fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'linked-'))), 'linked.ts');
  fs.writeFileSync(linked, 'export const linked = 0;\n');
  // Realpath'd: on macOS the temp dir is reached through a symlink, and a root that is not the real path puts
  // every file in it outside `server.fs.allow`, which reads as "does the file exist?"
  packDir = fs.realpathSync.native(
    packFixture({
      manifest: { id: 'dev-pack', name: 'Dev' },
      nodeModules: path.join(REPO_ROOT, 'node_modules'),
      files: {
        'src/entry.ts': `export { ${EXPORTED} } from '${SHARED}';\nexport { linked } from '../../${path.basename(path.dirname(linked))}/linked.ts';\n`,
        // What a build writes, there from an earlier one
        'dist/runtime/fe.js': '',
        '.apack/build/runtime/fe.js': '',
      },
    }),
  );
  entry = path.join(packDir, 'src', 'entry.ts');
  for (const file of [entry, linked]) sources.set(file, fs.readFileSync(file, 'utf8'));

  const vite = await import('vite');
  if (process.platform === 'darwin') {
    // The system's file events, stalled: nothing that happens in a folder is reported
    const fsevents = createRequire(createRequire(import.meta.url).resolve('vite'))('fsevents') as { watch: () => () => Promise<void> };
    vi.spyOn(fsevents, 'watch').mockReturnValue(async () => {});
  }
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
  for (const folder of [packDir, path.dirname(linked)]) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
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

// A build replaces `dist` while this server runs, which a watch held on it prevents on Windows
it('watches nothing a build writes', async () => {
  const folders = () => Object.keys(server.watcher.getWatched()).map((folder) => path.relative(packDir, folder));
  // The deepest folder there is, so the ones beside it have been looked at too
  await settles(() => expect(folders()).toContain(path.join('src', 'features', 'memos', 'be')));
  expect(folders().filter((folder) => /^(dist|\.apack)\b/.test(folder))).toEqual([]);
});

/** The ways a file is saved: an editor writes over it, and git, an agent or another editor puts a new one in its place */
const SAVES = {
  'written over': (file: string, text: string) => fs.writeFileSync(file, text),
  replaced: (file: string, text: string) => {
    fs.writeFileSync(`${file}.next`, text);
    fs.renameSync(`${file}.next`, file);
  },
  'deleted and written anew': (file: string, text: string) => {
    fs.rmSync(file);
    fs.writeFileSync(file, text);
  },
};
/** What a file holds after a save, which the save is known by */
const textOf = (file: string, save: string) => `${sources.get(file)}export const saved = '${save}';\n`;

/** A window that has loaded both modules, and asks for them again only when the server tells it that something changed */
async function openWindow() {
  const sent = vi.spyOn(server.environments.client.hot, 'send');
  // Vue's plugin sends a notice of its own beside each change
  const told = () =>
    sent.mock.calls.filter(
      ([message]: readonly [string | HotPayload, ...unknown[]]) => typeof message === 'object' && message.type !== 'custom',
    ).length;
  const urls = new Map([
    // In this order: a file outside the root is served once something that was served imports it
    [entry, `${origin}/runtime/fe.js`],
    [linked, `${origin}/@fs/${linked.split(path.sep).join('/').replace(/^\//, '')}`],
  ]);
  const held = new Map<string, string>();
  let heard: number;
  const load = async () => {
    heard = told();
    for (const [file, url] of urls) held.set(file, await (await fetch(url)).text());
  };
  await load();
  return {
    told,
    has: (file: string, save: string) =>
      settles(async () => {
        if (told() > heard) await load();
        expect(held.get(file)?.includes(`"${save}"`), `the window has ${path.basename(file)} as it was ${save}`).toBe(true);
      }),
  };
}

// On macOS that is by a watch on each file, since here no folder reports anything (`beforeAll`), and on Linux by one on each
// folder. A watch that ends with a file would miss what follows, so each save is followed by another
it('tells the window of every save, wherever the file is and however it was saved', async () => {
  const window = await openWindow();
  for (const file of [entry, linked]) {
    const saves = ['written over', 'replaced', 'replaced', 'deleted and written anew', 'written over'] as const;
    for (const [index, way] of saves.entries()) {
      const before = window.told();
      const save = `${way}, save ${index}`;
      SAVES[way](file, textOf(file, save));
      await window.has(file, save);
      if (process.platform !== 'win32') expect(window.told() - before, `told once that ${path.basename(file)} was ${save}`).toBe(1);
    }
  }
});

// As it is for a moment when git or an editor saves: the server may look just then. On Windows that is left to Vite's own
// watcher, which takes up a file that is back only some time after a window asked for it
it.skipIf(process.platform === 'win32')('tells the window of the saves of a file that was gone', async () => {
  const window = await openWindow();
  for (const file of [entry, linked]) {
    const before = window.told();
    fs.rmSync(file);
    await settles(() => expect(window.told(), `the window was told that ${path.basename(file)} is gone`).toBeGreaterThan(before));
    for (const save of ['written anew', 'written over']) {
      fs.writeFileSync(file, textOf(file, save));
      await window.has(file, save);
    }
  }
});
