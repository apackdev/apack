// A pack that its `pack.ts` defines, from its sources to running in the app.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compileFunction } from 'node:vm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { SCRIPT_NAMES } from '@apackdev/sdk/define';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { _appDirOf } from '@apackdev/sdk/utils';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { createFePackRegistry, createPackFrontends } from '@apackdev/host/fe';
import { createPackRegistry, getLoadedPackEntries, installPackFromLocal, readPackBuild } from '@apackdev/host/packs';
import { loadAppPacks } from '@apackdev/host/packs/runtime';
import { callCli, write } from '../_support/pack-builds.ts';

await packagesBuiltOrRefuse();

const FILES = {
  'pack.ts': `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';
import { greet } from './src/scripts/greet.ts';

export default definePack({
  id: 'demo-pack',
  name: 'Demo',
  features: { memos },
  scripts: [greet],
  content: { memos: { path: './src/content/memos.json', format: { format: 'json', entity: 'Memo', identity: ['title'] } } },
  documents: './src/pages',
  help: './src/help',
  dsl: { rows: { entry: './src/defs/rows.ts' } },
  textEditor: { mentions: { extensions: { mention: './src/mention.ts' }, isSuggestionActive: './src/suggesting.ts' } },
  appExtensions: { welcome: './src/welcome.vue' },
  build: { workers: { count: './src/count.worker.ts' } },
});
`,
  'src/features/memos/entities.ts': `import { entity, text } from '@apackdev/sdk/define';

export const Memo = entity({ title: text() });
`,
  'src/features/memos/feature.ts': `import { defineFeature } from '@apackdev/sdk/define';
import { create, query } from '#generated/ears.ts';
import { Memo } from './entities.ts';
import { stamp } from './stamp.ts';

export const memos = defineFeature({
  description: 'Fixture memos',
  entities: { Memo },
  steps: { stamp },
  views: { all: () => query('Memo').pickAll() },
  commands: { add: ({ title }: { title: string }) => create('Memo', { title }).id() },
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
});
`,
  'src/features/memos/page.vue': `<script setup lang="ts">
import { useFeature } from '#generated/fe.ts';

const all = useFeature('memos').view.all();
</script>
<template><p v-for="memo in all.data" :key="memo.id">{{ memo.title }}</p></template>
`,
  'src/features/memos/stamp.ts': `import { defineStep } from '@apackdev/sdk/define';

export const stamp = defineStep({ label: 'Stamp', icon: 'Stamp', run: () => 'stamped' });
`,
  'src/defs/rows.ts': 'export interface Row { id: string }\n',
  'src/mention.ts': `import { Extension } from '@tiptap/core';

export default Extension.create({ name: 'mention' });
`,
  'src/suggesting.ts': `import type { EditorState } from '@tiptap/pm/state';

export default (state: EditorState): boolean => state.selection.empty;
`,
  'src/welcome.vue': '<template><p>Welcome</p></template>\n',
  'src/scripts/greet.ts': `import { defineAction, text } from '@apackdev/sdk/define';

export const greet = defineAction({
  id: 'greet',
  label: 'Greet',
  params: { name: text() },
  run: ({ params }) => {
    const shout = (word: string) => word.toUpperCase();
    return 'Hello, ' + shout(params.name);
  },
});
`,
  'src/content/memos.json': JSON.stringify([{ title: 'Shipped' }]),
  'src/pages/guide/start.md': '---\nicon: 👋\n---\nBegin here',
  'src/help/start.md': '# Start\nFirst article\n',
  'src/count.worker.ts': "export const count = 'COUNT';\n",
};

let parent: string;
let whole: string;
let copies = 0;

beforeAll(async () => {
  parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-defined-pack-')));
  whole = packFixture({ at: path.join(parent, 'whole'), nodeModules: path.join(REPO_ROOT, 'node_modules'), files: FILES });
  await build(whole);
});
afterAll(() => fs.rmSync(parent, { recursive: true, force: true }));

const built = (root: string) => readPackBuild(path.join(root, 'dist'));

/** The built pack, copied, with `files` written over its sources */
function copy(files: Record<string, string> = {}): string {
  const root = path.join(parent, `copy-${++copies}`);
  fs.cpSync(whole, root, { recursive: true, verbatimSymlinks: true });
  write(root, files);
  return root;
}

async function build(root: string, ...args: string[]): Promise<string> {
  const { code, output } = await callCli(root, 'build', args);
  expect(code, output).toBe(0);
  return output;
}

it('is built whole, and the app runs what it defines', async () => {
  expect(Object.keys(built(whole).integrity.files)).toEqual(
    expect.arrayContaining([
      'apack.json',
      'snapshot.json',
      'runtime/index.cjs',
      'runtime/index.cjs.map',
      'runtime/workers/count.cjs',
      'runtime/content/memos.content.json',
      'runtime/documents/guide/start.md',
      'runtime/fe.js',
      expect.stringMatching(/^runtime\/.*page.*\.js$/),
    ]),
  );
  expect(built(whole).snapshot.help).toEqual([{ id: 'start', title: 'Start', body: 'First article' }]);

  const userDataDir = path.join(parent, 'user-data');
  vi.stubEnv('APACK_ENV', 'test');
  vi.stubEnv('APACK_USER_DATA_DIR', userDataDir);
  // The loader checks each pack's hostVersion against the app version
  startTestRuntime({ appVersion: '1.0.0' });
  await installPackFromLocal(whole, path.join(_appDirOf(userDataDir), 'packs'));
  const registry = createPackRegistry();
  const { loaded } = loadAppPacks(registry);
  expect(loaded.map(({ manifest }) => manifest.id)).toEqual(['demo-pack']);
  expect(registry.surfaceIds()).toContain('demo-pack/memos');
  expect(registry.getRegisteredEntityTypes()).toContain('Memo');
  expect(Object.keys(registry.getPackRegistration('demo-pack')?.features?.memos?.commands ?? {})).toEqual(['add']);
  expect([...registry.scripts().keys()]).toEqual(['demo-pack/greet']);
  expect(
    registry
      .steps()
      .get('demo-pack/stamp')!
      .run({} as never),
  ).toBe('stamped');
  expect(fs.readFileSync(registry.workerFile('demo-pack', 'count')!, 'utf8')).toContain('COUNT');
  expect(registry.catalog.dslDefinitions()['demo-pack']!.rows).toMatch(/declare module "@app\/defs\/rows" \{[\s\S]*interface Row/);
  const pages = registry.documents().get('demo-pack')!;
  expect(fs.readFileSync(path.join(pages, 'guide/start.md'), 'utf8')).toBe(FILES['src/pages/guide/start.md']);

  // A window is told what runs, and fetches its frontend from the installed build. What packs share is the app's
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(userDataDir, 'node_modules'), 'dir');
  const [pack] = getLoadedPackEntries(registry);
  const files = pathToFileURL(loaded[0]!.dir!).href;
  const importModule = (url: string) => import(/* @vite-ignore */ url.replace(`pack://demo-pack/builds/${pack!.buildRevision}`, files));
  const styles = { prepare: () => ({ ready: Promise.resolve(), commit() {}, dispose() {} }), remove() {} };
  const window = createFePackRegistry();
  await createPackFrontends({ importModule, styles }, window).load(pack!);
  expect([...window.surfaceBindings().keys()]).toEqual(['demo-pack/memos']);
  expect(window.surfaceBindings().get('demo-pack/memos')).toMatchObject({ packId: 'demo-pack', build: pack!.buildRevision });
  expect(window.stepIcon('demo-pack/stamp')).toBeDefined();
  expect(window.textEditor()).toMatchObject([
    { groupId: 'mentions', binding: { extensions: { mention: { name: 'mention' } }, isSuggestionActive: expect.any(Function) } },
  ]);
  expect(window.appExtension('welcome')).toBeDefined();
});

it('ships a script as text that a person can read and the app can run, in a minified build too', async () => {
  const root = copy();
  await build(root, '--release');
  const { integrity, manifest } = built(root);
  expect(Object.keys(integrity.files).filter((file) => file.endsWith('.map'))).toEqual([]);
  expect(manifest.scripts).toEqual(built(whole).manifest.scripts);
  const { code } = manifest.scripts![0]!;
  expect(code).toBe("const shout = (word) => word.toUpperCase();\nreturn 'Hello, ' + shout(params.name);");
  expect(await compileFunction(`return (async () => {\n${code}\n})();`, [...SCRIPT_NAMES])({ name: 'Ada' })).toBe('Hello, ADA');
});

it('writes what was generated again when it is gone, though the build is the one there was', async () => {
  const root = copy();
  expect(await build(root)).toContain('dist/ is up to date');
  fs.rmSync(path.join(root, 'src/__generated__'), { recursive: true });
  await build(root);
  expect(fs.readFileSync(path.join(root, 'src/__generated__/fe.ts'), 'utf8')).toContain('useFeature');
  expect(built(root).revision).toBe(built(whole).revision);
});

it('says of a pack that cannot run where that is, and leaves the dist there was', async () => {
  const root = copy({ 'src/features/memos/entities.ts': "export const Memo = JSON.parse('nothing');\n" });
  const { code, output } = await callCli(root, 'build');
  expect(code, output).toBe(1);
  expect(output.slice(output.indexOf('Build failed')).split('\n')).toEqual([
    'Build failed, and dist/ is as it was:',
    expect.stringContaining('- backend: src/features/memos/entities.ts:1 failed when it was imported'),
  ]);
  expect(built(root).revision).toBe(built(whole).revision);
});

it('says which feature the pack leaves out', async () => {
  const root = copy({ 'src/features/boards/feature.ts': 'export {};\n' });
  expect(await build(root)).toContain("! src/features/boards/feature.ts is no part of the pack: pack.ts doesn't list boards");
});
