// The entry of a pack's frontend bundle, as a window runs it: bundled, imported, and registered with the pack's manifest.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { defineBlocks, defineFeature, definePack, defineStep } from '@apackdev/sdk/define';
import { frontendRegistrationOf, type PackFrontend } from '@apackdev/sdk/fe';
import { describePack, frontendModulesOf } from '@apackdev/sdk/framework';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FRONTEND_ENTRY } from '@apackdev/host/pack-format';
import { frontendModules } from '../../../src/pack-build/pack/frontend.ts';

const pack = definePack({
  id: 'mine',
  name: 'Mine',
  features: {
    board: defineFeature({
      description: 'A board',
      surface: {
        label: 'Board',
        icon: 'Kanban',
        state: './fe/state.ts',
        canvas: { list: './fe/list.vue', card: './fe/card.vue' },
        chat: './fe/chat.vue',
      },
      steps: { stamp: defineStep({ label: 'Stamp', icon: 'Stamp', run: () => null }) },
      blocks: defineBlocks({ ask: { kind: 'input', fe: './fe/Ask.vue' } }),
    }),
    memos: defineFeature({ description: 'Memos', surface: { label: 'Memos', icon: 'StickyNote', page: './page.vue' } }),
  },
  appExtensions: { welcome: './src/Welcome.vue' },
});
const manifest = describePack(pack, { version: '1.0.0' });

let root: string;
const loaded: string[] = [];
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-frontend-entry-'));
  loaded.length = 0;
  Object.assign(globalThis, { loadedModules: loaded });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** Bundles the entry as written, over modules that each say when they load and draw their own name */
async function importEntry(): Promise<PackFrontend> {
  const modules = frontendModulesOf(pack).map((module) => ({
    ...module,
    file: path.join(root, module.at[0] === 'features' ? `src/features/${module.at[1]}/feature.ts` : 'pack.ts'),
  }));
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  for (const { file, path: named } of modules) {
    const name = JSON.stringify(path.basename(named));
    write(path.resolve(path.dirname(file), named), `loadedModules.push(${name}); export default { setup: () => () => ${name} };`);
  }
  for (const [file, text] of Object.entries(frontendModules(root, manifest, modules))) write(path.join(root, file), text);
  const outdir = path.join(root, 'dist');
  await build({
    entryPoints: { fe: path.join(root, FRONTEND_ENTRY) },
    outdir,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    format: 'esm',
    splitting: true,
    loader: { '.vue': 'js' },
    // The same Vue as draws it below
    alias: { vue: import.meta.resolve('vue').replace('file://', '') },
    nodePaths: [path.join(import.meta.dirname, '../../../../../node_modules')],
    logLevel: 'silent',
  });
  return ((await import(pathToFileURL(path.join(outdir, 'fe.mjs')).href)) as { default: PackFrontend }).default;
}

it('registers each module where the definition names it, with every icon the manifest does', async () => {
  const { features, blocks, steps, appExtensions } = frontendRegistrationOf(manifest, await importEntry());
  const board = features!.board.surface!;
  const draw = (component: unknown) => renderToString(createSSRApp(component as object));
  const canvas = board.canvas as Record<string, unknown>;
  expect(await draw(canvas.list)).toBe('list.vue');
  expect(await draw(canvas.card)).toBe('card.vue');
  expect(await draw(board.chat)).toBe('chat.vue');
  expect(await draw(blocks![0].fe!.component)).toBe('Ask.vue');
  expect(await draw(steps!.stamp)).toContain('<svg');
  expect(await draw(appExtensions!.welcome)).toBe('Welcome.vue');
  expect(await draw(board.icon)).toContain('<svg');
});

it('loads with the window what it starts with, and the rest once it is drawn', async () => {
  const entry = await importEntry();
  expect(loaded.sort()).toEqual(['Ask.vue', 'chat.vue', 'state.ts']);
  await renderToString(createSSRApp(entry.features!.memos.surface!.page as object));
  expect(loaded).toContain('page.vue');
  expect(loaded).not.toContain('list.vue');
});

it('is there for a pack that only has a step, whose icon the window draws, and not for one that draws nothing', () => {
  const entryOf = (steps?: Record<string, ReturnType<typeof defineStep>>) => {
    const defined = definePack({ id: 'mine', name: 'Mine', features: { board: defineFeature({ description: 'A board', steps }) } });
    return frontendModules(root, describePack(defined, { version: '1.0.0' }), [])[FRONTEND_ENTRY];
  };
  expect(entryOf({ stamp: defineStep({ label: 'Stamp', icon: 'Stamp', run: () => null }) })).toContain(
    "import { Stamp } from 'lucide-vue-next';",
  );
  expect(entryOf()).toBeUndefined();
});
