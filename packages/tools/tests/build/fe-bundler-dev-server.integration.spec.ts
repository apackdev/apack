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
 * A window here is what it asks the server for. What a real one does with the answers, an edit above all, is held by
 * `tests/e2e/app-integration/pack-dev.spec.ts`.
 *
 * In the expensive half because it stands a real Vite dev server up.
 */
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { createLogger, type HotPayload, type InlineConfig, type Plugin, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { settles } from '@apackdev/sdk/testing/waiting';
import { createPackDevServer, packDevServerConfig } from '../../src/build/fe-bundler.ts';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_LAYOUT } from '@apackdev/host/packs';
import { DEV_SERVER_HOST } from '@apackdev/host/packs/dev-server';

/** A host-shared module: the pack must get the app's instance, so the server leaves it for the import map */
const SHARED = '@apackdev/sdk/fe';
/** A name it really exports, so the import under test is one a pack could actually write */
const EXPORTED = 'useShell';

let server: ViteDevServer;
/** What the server printed as an error */
const problems: string[] = [];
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
      files: {
        'src/entry.ts': `export { ${EXPORTED} } from '${SHARED}';
export { linked } from '../../${path.basename(path.dirname(linked))}/linked.ts';
export { default as page } from './page.vue';
export const later = () => import('./later.ts');
`,
        // No class of the app's own, whose stylesheet has only those
        'src/page.vue': '<template><p class="mt-[13px]">A page</p></template>\n<style>p { color: red }</style>\n',
        // As a page is, loaded once it is opened. The icons come with the SDK, since this pack has none
        'src/later.ts': "export { Cron } from 'croner';\nexport { NotebookPen } from 'lucide-vue-next';\n",
        // Read by Tailwind alone, since nothing imports it
        'src/unused.ts': "export const unused = 'mb-[13px]';\n",
        // What a build writes, there from an earlier one
        'dist/runtime/fe.js': '',
        '.apack/build/runtime/fe.js': '',
      },
    }),
  );
  fs.mkdirSync(path.join(packDir, 'node_modules'));
  for (const name of ['@apackdev', 'croner']) {
    fs.symlinkSync(path.join(REPO_ROOT, 'node_modules', name), path.join(packDir, 'node_modules', name), 'dir');
  }
  entry = path.join(packDir, 'src', 'entry.ts');
  for (const file of [entry, linked]) sources.set(file, fs.readFileSync(file, 'utf8'));

  if (process.platform === 'darwin') {
    // The system's file events, stalled: nothing that happens in a folder is reported
    const fsevents = createRequire(createRequire(import.meta.url).resolve('vite'))('fsevents') as { watch: () => () => Promise<void> };
    vi.spyOn(fsevents, 'watch').mockReturnValue(async () => {});
  }
  ({ server, origin } = await startServer());
});

/**
 * The server `apack pack dev` runs, from the config it makes and not a copy of it.
 * **Listening on a real port, not middlewareMode**, because most answers below are response bodies: a window asks over
 * HTTP, and a middleware is the only hook that runs after `vite:import-analysis`.
 */
async function startServer(also: InlineConfig = {}): Promise<{ server: ViteDevServer; origin: string }> {
  const config = await packDevServerConfig(packDir, entry, {}, 0);
  const customLogger = { ...createLogger('silent'), error: (problem: string) => void problems.push(problem) };
  const server = await createPackDevServer({ ...config, customLogger, ...also, plugins: [also.plugins, config.plugins] });
  await server.listen();
  const address = server.httpServer!.address();
  return { server, origin: `http://${DEV_SERVER_HOST}:${typeof address === 'object' && address !== null ? address.port : 0}` };
}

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

// As it starts it looks through the pack for packages to prepare, and what a window asks for waits until that is over. One
// that is found only as a page is opened loads the window again
it('answers a window that asks as it starts, and has found what a page takes from a package', async () => {
  let asks!: () => void;
  const asked = new Promise<void>((resolve) => (asks = resolve));
  /** Holds that look back until it has been asked for a module, and has come as far as what this one imports */
  const late: Plugin = {
    name: 'late',
    enforce: 'pre',
    async resolveId(source, _importer, { scan }: { isEntry: boolean; scan?: boolean }) {
      if (scan) await asked;
      else if (source === './page.vue') setImmediate(asks);
    },
  };
  const starting = await startServer({ plugins: [late], cacheDir: path.join(packDir, '.vite') });
  try {
    expect((await fetch(`${starting.origin}/src/entry.ts`)).status).toBe(200);
    const found = starting.server.environments.client.depsOptimizer!.metadata.depInfoList.map(({ id }) => id);
    expect(found).toEqual(expect.arrayContaining(['croner', 'lucide-vue-next']));
  } finally {
    await starting.server.close();
  }
});

/** What a window is served that loads the pack, by address: the entry under the name it has in a build, and all it imports */
async function loadPack(url = `/${PACK_LAYOUT.feEntry}`, loaded = new Map<string, string>()): Promise<Map<string, string>> {
  const response = await fetch(`${origin}${url}`);
  const code = await response.text();
  expect(response.ok, `the dev server answered ${response.status} for ${url}: ${code}`).toBe(true);
  loaded.set(url, code);
  for (const [, imported] of code.matchAll(/(?:from|import\(?)\s*"(\/[^"]+)"/g)) {
    if (!loaded.has(imported!)) await loadPack(imported, loaded);
  }
  return loaded;
}

// The half the plugin container cannot answer. `vite:import-analysis` rewrites what it serves, and an
// external it rewrites to `/@id/<specifier>` — which the browser asks *this* server for, where nothing can
// answer it. So the pack's frontend has to arrive naming the specifier, for the document's import map to resolve.
it('serves the pack entry with the specifier still bare', async () => {
  const code = (await loadPack()).get('/src/entry.ts');

  expect(code, `${SHARED} was rewritten to a URL only this server could answer, so the import map never sees it`).not.toContain(
    `/@id/${SHARED}`,
  );
  expect(code).toContain(`"${SHARED}"`);
  expect(code, 'the dev server pre-bundled the shared module, so the pack would get its own copy').not.toContain(
    '/node_modules/.vite/deps/',
  );
});

it("serves the classes of the pack's files", async () => {
  expect([...(await loadPack()).values()].join('\n')).toContain('margin-top: 13px');
});

// A window imports what it takes from the app by names that this server has nothing for, which is as it should be
it('reports nothing of a pack that has nothing wrong with it', async () => {
  await loadPack();
  await server.environments.client.waitForRequestsIdle();
  expect(problems).toEqual([]);
});

// A build replaces `dist` while this server runs, which a watch held on it prevents on Windows
it('watches nothing a build writes', async () => {
  const folders = () => Object.keys(server.watcher.getWatched()).map((folder) => path.relative(packDir, folder));
  // The deepest folder there is, so the ones beside it have been looked at too
  await settles(() => expect(folders()).toContain(path.join('src', 'features', 'memos')));
  expect(folders().filter((folder) => /^(dist|\.apack)\b/.test(folder))).toEqual([]);
});

// Vite changes a style in the page that is there. For the rest a built app's window loads its page again
it('has a window load its page again for a save that changed more than a style', async () => {
  await loadPack();
  const sent = vi.spyOn(server.environments.client.hot, 'send');
  /** What the window is told of a save, once Vite has told it what it takes for its own */
  const toldOf = async (file: string, was: string, now: string) => {
    sent.mockClear();
    const text = fs.readFileSync(path.join(packDir, file), 'utf8');
    expect(text).toContain(was);
    fs.writeFileSync(path.join(packDir, file), text.replace(was, now));
    await settles(() => expect(sent).toHaveBeenCalledWith(expect.objectContaining({ type: 'update' })));
    return sent.mock.calls
      .map(([message]: readonly [string | HotPayload, ...unknown[]]) => message)
      .filter((message) => typeof message === 'string');
  };
  expect(await toldOf('src/page.vue', 'A page', 'Another page')).toEqual(['apack:needs-load']);
  expect(await toldOf('src/page.vue', 'red', 'blue')).toEqual([]);
  expect(await toldOf('src/unused.ts', '13px', '14px')).toEqual([]);
});

// The page that opened with it has failed, and Vite tells nobody of a module that it has served to none
it('has a window load its page again for a style that was wrong from the start', async () => {
  const file = path.join(packDir, 'src/slip.vue');
  fs.writeFileSync(file, '<template><p>A slip</p></template>\n<style>p { color: red </style>\n');
  expect((await fetch(`${origin}/src/slip.vue`)).status).toBe(200);
  expect((await fetch(`${origin}/src/slip.vue?vue&type=style&index=0&lang.css`)).status).toBe(500);
  expect(problems.splice(0), 'the slip is reported').toEqual([expect.stringContaining('Unclosed block')]);

  const sent = vi.spyOn(server.environments.client.hot, 'send');
  sent.mockClear();
  fs.writeFileSync(file, '<template><p>A slip</p></template>\n<style>p { color: red }</style>\n');
  await settles(() => expect(sent).toHaveBeenCalledWith('apack:needs-load'));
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
    [entry, `${origin}/src/entry.ts`],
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
