// From `npm run dev`, an edit to a component of any pack whose source this machine has patches that component, and does not
// reload the window and lose what it held. That holds while the pack's modules are in this dev server's own graph, where
// the update finds a module that accepts it: `virtual:dev-pack-frontends` names each local pack's frontend, and a pack
// fetched over `pack://` is outside it. So the graph is walked from the page's entry, as a browser does it, rather than
// asked for the pack's file. Which packs are in the map is `@apackdev/host`'s `tests/build/dev-pack-frontends.spec.ts`.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer, isFileLoadingAllowed, normalizePath, type HotPayload, type ViteDevServer } from 'vite';
import { settles } from '@apackdev/sdk/testing/waiting';
import { linkedPackageDirectories } from '@apackdev/host/build/linked-packages';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';

/** One pack the app ships, and one that is not in `packages/` at all, reached the same way */
const PACKS = [
  { label: 'the pack the app ships', component: 'packages/default-setup/src/features/pages/page.vue' },
  { label: 'a pack outside the workspace', component: 'tests/packs/external-pack/src/features/memos/fe/settings.vue' },
];

/** Packages from a local checkout of their repository: none, but after `npm run deps:local` */
const LINKED = linkedPackageDirectories(REPO_ROOT);

let server: ViteDevServer;
let cacheDir: string;
let walked = 0;
let prepared: string[];
let served: string[];

beforeAll(async () => {
  const external = path.join(REPO_ROOT, 'tests', 'packs', 'external-pack');
  expect(
    fs.existsSync(path.join(external, 'src', '__generated__', 'frontend.ts')),
    'External fixture frontend is missing; run npm run test:external-pack:contract first',
  ).toBe(true);
  // How a pack outside `packages/` joins the loop, by its absolute path: a relative one would be read from wherever
  // vitest was started
  vi.stubEnv('APACK_DEV_PACK_DIRS', external);
  // A cache of its own, as empty as a new checkout's: one that was used before holds what a window once had to wait for
  cacheDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dev-server-')));
  if (process.platform === 'darwin') {
    // The system's file events, stalled: nothing that happens in a folder is reported
    const fsevents = createRequire(createRequire(import.meta.url).resolve('vite'))('fsevents') as { watch: () => () => Promise<void> };
    vi.spyOn(fsevents, 'watch').mockReturnValue(async () => {});
  }
  server = await createServer({
    mode: 'development',
    root: path.join(REPO_ROOT, 'packages', 'renderer'),
    cacheDir,
    logLevel: 'error',
    server: { fs: { allow: [REPO_ROOT, cacheDir] } },
  });
  await server.listen();
  const packages = server.environments.client.depsOptimizer!;
  const known = () => [...new Set([...Object.keys(packages.metadata.discovered), ...Object.keys(packages.metadata.optimized)])];
  await packages.scanProcessing;
  prepared = known();

  // Populate the graph the way a browser loading the page does: from the entry, following every import edge
  // the transforms discover, the pack map's dynamic ones included. Not the files a stylesheet watches:
  // Tailwind records every source it scans (a pack's backend included) as a dependency of `style.css`, a
  // node with no id that a browser never requests, and transforming one hands node-only packages to the
  // browser's dependency optimizer
  const seen = new Set<string>();
  let queue = ['/src/main.ts'];
  for (let depth = 0; depth < 12 && queue.length > 0; depth++) {
    const next = new Set<string>();
    await Promise.all(
      queue.map(async (url) => {
        if (seen.has(url) || seen.size > 4000) return;
        seen.add(url);
        try {
          await server.transformRequest(url);
          const mod = await server.moduleGraph.getModuleByUrl(url);
          for (const imported of mod?.importedModules ?? []) if (imported.id) next.add(imported.url);
        } catch {
          /* a module the page would not have reached either */
        }
      }),
    );
    queue = [...next];
  }
  walked = seen.size;
  served = known();
});

afterAll(async () => {
  try {
    await server?.close();
  } finally {
    vi.unstubAllEnvs();
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

describe('a pack whose source this machine has', () => {
  it('walks a graph, so the cases below are not asking about nothing', () => {
    expect(walked, 'the entry transformed nothing — the dev server config is broken, not the packs').toBeGreaterThan(500);
  });

  // The server prepares a package in one go with the rest, so one it first hears of from an open window means doing
  // them again, and that window is reloaded
  it('has the packages it imports prepared before a window asks for them', () => {
    // One that is linked is served as source is, file by file, and there is nothing to prepare
    const view = fs.realpathSync(path.join(REPO_ROOT, 'node_modules/@apackdev/terminal-view'));
    expect(prepared.includes('@apackdev/terminal-view')).toBe(!LINKED.includes(view));
    expect(served.filter((name) => !prepared.includes(name))).toEqual([]);
  });

  // What is not allowed is a 403 in the window, and whatever imports it doesn't load
  it('may be served the packages that are linked from another checkout, and nothing else out there', () => {
    const may = (file: string) => isFileLoadingAllowed(server.config, normalizePath(file));
    expect(LINKED.filter((directory) => !may(path.join(directory, 'package.json')))).toEqual([]);
    expect(may(path.join(path.dirname(REPO_ROOT), 'elsewhere', 'package.json'))).toBe(false);
  });

  it.each(PACKS)("has $label in the renderer's own module graph, accepting its own updates", ({ component }) => {
    const file = path.join(REPO_ROOT, component);
    expect(fs.existsSync(file), `${component} is gone — point this at a component that exists`).toBe(true);

    // The component's own module, whose id is the file: a file also has its SFC parts (`?vue&type=style…`)
    // and a file-only node for what watches it (Tailwind's sources), neither of which is what an edit patches
    const mod = [...(server.moduleGraph.getModulesByFile(file) ?? [])].find((m) => m.id === normalizePath(file));
    expect(
      mod,
      `${component} is not in the graph: its pack is fetched over pack://, so editing it reloads `
        + 'the window. APACK_DEV_PACK_DIRS or the workspace scan is what puts it here',
    ).toBeDefined();
    // Vite's condition for patching a module instead of reloading the page
    expect(mod!.isSelfAccepting, `${component} is in the graph but does not accept its own updates`).toBe(true);
    expect(mod!.importers.size, `nothing imports ${component}, so an update has no boundary to stop at`).toBeGreaterThan(0);
  });
});

// Most of what this server serves is outside its root, where Vite's own watcher has nothing but the system's file events,
// and those are stalled here. A save that replaces the file, as git's and an agent's do, is followed by another
it.runIf(process.platform === 'darwin')('tells the window of each save of a file it serves, though no file event comes', async () => {
  const file = path.join(cacheDir, 'served.js');
  const save = (text: string) => {
    fs.writeFileSync(`${file}.next`, `${text}\nimport.meta.hot?.accept();\n`);
    fs.renameSync(`${file}.next`, file);
  };
  save('export const saved = 0;');
  await server.transformRequest(`/@fs${file}`);
  const sent = vi.spyOn(server.environments.client.hot, 'send');
  // What the window acts on. Vue's plugin sends a notice of its own beside each
  const told = () =>
    sent.mock.calls.filter(
      ([message]: readonly [string | HotPayload, ...unknown[]]) => typeof message === 'object' && message.type !== 'custom',
    );
  for (const count of [1, 2, 3]) {
    save(`export const saved = ${count};`);
    await settles(() => expect(told()).toHaveLength(count));
    expect((await server.transformRequest(`/@fs${file}`))?.code).toContain(`saved = ${count}`);
  }
});
