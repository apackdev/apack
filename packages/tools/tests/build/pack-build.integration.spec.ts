// A pack's build, whole: what it writes, when it writes nothing, and what is left when it doesn't finish.
//
// One pack is built for the file. A case that changes something has a copy of it, `dist` included, which is still the
// build of those sources: a receipt holds no path.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { FRONTEND_ENTRY } from '@apackdev/host/pack-format';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { settles } from '@apackdev/sdk/testing/waiting';
import { discoverDevPackFrontends } from '@apackdev/host/build/discover';
import { PACK_BUILD_STAGING_DIR } from '@apackdev/host/build/pack-workdir';
import { packagesBuiltOrRefuse, REPO_ROOT } from '@apackdev/host/build/packages-built';
import { PACK_RECEIPT_FILE, readPackReceipt } from '@apackdev/host/build/pack-receipt';
import { readPackBuild } from '@apackdev/host/packs';
import { buildHeld, HELD_COMPILER, HELD_MODULE, letBuildGo } from '../_support/held-build.ts';
import { bundleDslDefs } from '../../src/build/dsl-defs.ts';
import { backendRevision } from '../../src/build/watch.ts';
import { callCli, CLI, write } from '../_support/pack-builds.ts';
import { runCommand } from '../_support/run-command.ts';

// Which packs the app's dev server compiles from source is that function's answer (`dev-pack-frontends.spec.ts`); a pack
// in a temporary folder is never one of them, so a case says so
vi.mock('@apackdev/host/build/discover', { spy: true });
// Whether a build made the definitions, or kept those of the one before
vi.mock('../../src/build/dsl-defs.ts', { spy: true });

await packagesBuiltOrRefuse();

const ID = 'whole-pack';
const FILES = {
  'pack.ts': `import { definePack } from '@apackdev/sdk/define';
import { memos } from './src/features/memos/feature.ts';
import { apply } from './src/lifecycle.ts';
import compile from './src/rows.ts';

export default definePack({
  id: '${ID}',
  name: 'Whole pack',
  features: { memos },
  content: { rows: { path: './content/rows', format: { compile, entity: 'Memo', identity: ['title'] } } },
  onInit: apply,
  help: './docs/help',
  dsl: { rows: { entry: './src/row.ts' } },
  build: { workers: { count: './src/count.worker.ts' } },
});
`,
  'src/features/memos/feature.ts': `import { defineFeature, entity, text } from '@apackdev/sdk/define';

export const Memo = entity({ title: text() });

export const memos = defineFeature({
  description: 'Shows rows.',
  entities: { Memo },
  surface: { label: 'Memos', icon: 'NotebookPen', page: './page.vue' },
});
`,
  'src/features/memos/page.vue': `<script setup lang="ts">
const lazy = () => import('./lazy.ts');
const work = () => new Worker(new URL('./page.worker.ts', import.meta.url), { type: 'module' });
</script>
<template><button class="rows text-[#abcdef]" @click="lazy" @focus="work">Rows</button></template>
<style src="./page.css"></style>
`,
  'src/features/memos/page.css': '.rows { color: #123456; }\n',
  'src/features/memos/lazy.ts': "export const lazy = 'LAZY';\n",
  'src/features/memos/page.worker.ts': "self.postMessage('PAGE');\n",
  'src/count.worker.ts': "export const count = 'COUNT';\n",
  'src/lifecycle.ts': 'export function apply() {}\n',
  'src/row.ts': 'export interface Row { title: string }\n',
  'src/rows.ts': `import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
export default ({ path }: { path: string }) => readdirSync(path).map((file) => JSON.parse(readFileSync(join(path, file), 'utf8')));
`,
  'content/rows/first.json': JSON.stringify({ title: 'First row' }),
  'docs/help/start.md': '# Start\nFirst article\n',
  'public/nested/proof.txt': 'PUBLIC',
  // The bundle takes this name
  'public/fe.js': 'throw new Error("A public file took the bundle\'s place");\n',
};

let parent: string;
let whole: string;
let copies = 0;

beforeAll(async () => {
  parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'apack-pack-build-')));
  whole = packFixture({
    at: path.join(parent, 'whole'),
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    files: FILES,
  });
  const { code, output } = await callCli(whole, 'build');
  if (code !== 0) throw new Error(output);
});
afterEach(() => {
  vi.mocked(discoverDevPackFrontends).mockReset();
  vi.mocked(bundleDslDefs).mockClear();
});
afterAll(() => {
  // Windows removes no folder that a process is in, so this fails there when a case leaves one behind. A build that a case
  // kills has closed once what it started is gone too, since that holds its error output. The retries are for a file that
  // somebody else reads for a moment, as a virus scanner does with a new one
  fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10 });
});

const dist = (root: string) => path.join(root, 'dist');
const revision = (root: string) => readPackBuild(dist(root)).revision;
/** Every script a window can load of the pack: a page is in a file of its own, which it loads as it draws it */
const windowScripts = (root: string) =>
  Object.keys(readPackBuild(dist(root)).integrity.files)
    .filter((file) => file.endsWith('.js'))
    .map((file) => fs.readFileSync(path.join(dist(root), file), 'utf8'))
    .join('\n');
/** Which `dist` this is: a build that does nothing leaves the folder there was */
const placed = (root: string) => fs.statSync(dist(root), { bigint: true }).ino;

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

async function failedBuild(root: string): Promise<string> {
  const { code, output } = await callCli(root, 'build');
  expect(code, output).toBe(1);
  return output;
}

/** `apack pack build` in a process of its own, which a case can do something beside */
function startBuild(root: string) {
  const child = spawn(process.execPath, [CLI, 'pack', 'build'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += String(chunk)));
  const closed = once(child, 'close') as Promise<[number | null, NodeJS.Signals | null]>;
  return { child, output: () => output, closed };
}

it('writes every part of the pack, sealed, and a receipt that says nothing of this machine', () => {
  const { integrity, snapshot } = readPackBuild(dist(whole));
  expect(Object.keys(integrity.files)).toEqual(
    expect.arrayContaining([
      'apack.json',
      'snapshot.json',
      'runtime/index.cjs',
      'runtime/index.cjs.map',
      'runtime/workers/count.cjs',
      'runtime/content/content.json',
      'runtime/content/rows.content.json',
      'runtime/fe.js',
      'runtime/fe.js.map',
      'runtime/fe.css',
      'runtime/nested/proof.txt',
      expect.stringMatching(/^runtime\/.*lazy.*\.js$/),
      expect.stringMatching(/^runtime\/.*page\.worker.*\.js$/),
    ]),
  );
  const built = (file: string) => fs.readFileSync(path.join(dist(whole), file), 'utf8');
  expect(built('runtime/content/rows.content.json')).toContain('First row');
  // Its own style, and the class Tailwind made of what the template says
  expect(built('runtime/fe.css')).toContain('#123456');
  expect(built('runtime/fe.css')).toContain('.text-\\[\\#abcdef\\]');
  expect(built('runtime/fe.js')).not.toContain("took the bundle's place");
  expect(snapshot.help).toEqual([{ id: 'start', title: 'Start', body: 'First article' }]);
  expect(snapshot.dslDefinitions?.rows).toContain('interface Row');

  expect(readPackReceipt(dist(whole))).toEqual({
    inputs: expect.stringMatching(/^[0-9a-f]{64}$/),
    options: [],
    revision: revision(whole),
  });
  expect(Object.keys(JSON.parse(built(PACK_RECEIPT_FILE)))).toEqual(['inputs', 'options', 'revision']);
});

it('does nothing when nothing changed, wherever the pack is, and makes the same again when forced', async () => {
  const root = copy();
  const there = placed(root);
  // A file saved with what it held is the file it was
  fs.utimesSync(path.join(root, 'src/lifecycle.ts'), new Date(), new Date());
  expect(await build(root)).toContain('dist/ is up to date');
  expect(placed(root)).toBe(there);

  expect(await build(root, '--force')).toMatch(/dist\/ is Whole pack v1\.0\.0, built in/);
  expect(placed(root)).not.toBe(there);
  expect(revision(root)).toBe(revision(whole));
});

it('builds again over output something changed, and for options that ask for more than is there', async () => {
  const root = copy();
  fs.appendFileSync(path.join(dist(root), 'runtime/index.cjs'), '\n// edited\n');
  expect(await build(root)).toContain('built in');
  expect(revision(root)).toBe(revision(whole));

  // A complete build holds everything a development one does, and not the other way round
  expect(await build(root, '--dev')).toContain('dist/ is up to date');
  await build(root, '--dev', '--force');
  expect(readPackReceipt(dist(root))!.options).toEqual(['--dev']);
  await build(root, '--release');
  expect(readPackReceipt(dist(root))!.options).toEqual(['--release']);
  expect(Object.keys(readPackBuild(dist(root)).integrity.files).filter((file) => file.endsWith('.map'))).toEqual([]);
});

it('names every stage that failed at once, and leaves the dist there was', async () => {
  const root = copy({
    'src/features/memos/be/log.ts': "console.log('memos');\n",
    'content/rows/first.json': 'not JSON',
    'src/row.ts': "export type { Row } from './missing.ts';\n",
    'src/features/memos/page.vue': '<template><button>Rows</template>\n',
  });
  const output = await failedBuild(root);
  expect(output).toContain('Build failed, and dist/ is as it was:');
  for (const stage of ['rules', 'content', 'definitions', 'frontend']) expect(output).toContain(`\n  - ${stage}: `);
  expect(revision(root)).toBe(revision(whole));
  expect(fs.existsSync(path.join(root, PACK_BUILD_STAGING_DIR))).toBe(false);
});

it('stops at a pack that cannot be described, naming all that has to change in it', async () => {
  const root = copy({ 'docs/help/start.md': 'An article without a title\n' });
  fs.rmSync(path.join(root, 'src/features/memos/page.vue'));
  const output = await failedBuild(root);
  expect(output).toContain(`
  - backend: Pack "${ID}" is not right yet:
  features.memos.surface.page names src/features/memos/page.vue, which doesn't exist
  docs/help/start.md has to begin with its title, as "# Getting started" is one`);
  expect(output).not.toContain('- frontend: ');
  expect(revision(root)).toBe(revision(whole));
});

it('fails naming the file when one changed during the build', async () => {
  const root = copy({
    'src/rows.ts': `import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
export default ({ packDir }: { packDir: string }) => {
  appendFileSync(join(packDir, 'src/lifecycle.ts'), '// saved\\n');
  return [];
};
`,
  });
  expect(await failedBuild(root)).toContain('src/lifecycle.ts changed during the build. Build again');
  expect(revision(root)).toBe(revision(whole));
});

it('refuses a file outside the pack, whichever stage used it, and takes one linked into the pack', async () => {
  write(path.join(parent, 'outside'), {
    'backend.ts': 'export const backend = 1;\n',
    'content.ts': 'export const content = [];\n',
    'definitions.ts': 'export interface Row { title: string }\n',
    'frontend.css': '.rows { color: #654321; }\n',
    'image.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
  });
  const root = copy({
    'src/lifecycle.ts': "import { backend } from '../../outside/backend.ts';\nexport function apply() { return backend; }\n",
    'src/rows.ts': "import { content } from '../../outside/content.ts';\nexport default () => content;\n",
    'src/row.ts': "export type { Row } from '../../outside/definitions.ts';\n",
    'src/features/memos/page.css':
      '@import "../../../../outside/frontend.css";\n.rows { background: url("../../../../outside/image.svg?no-inline"); }\n',
  });
  const files = ['backend.ts', 'content.ts', 'definitions.ts', 'frontend.css', 'image.svg'].map((file) => `../outside/${file}`);
  expect(await failedBuild(root)).toContain(`the pack uses ${files.join(', ')}, which no build would notice a change to`);
  expect(revision(root)).toBe(revision(whole));

  const linked = copy({ 'src/features/memos/page.css': '@import "./shared.css";\n' });
  fs.symlinkSync(path.join(parent, 'outside', 'frontend.css'), path.join(linked, 'src/features/memos/shared.css'));
  await build(linked);
  expect(fs.readFileSync(path.join(dist(linked), 'runtime/fe.css'), 'utf8')).toContain('#654321');
});

it('refuses a tsconfig that takes its options from outside the pack', async () => {
  write(path.join(parent, 'shared'), { 'tsconfig.json': JSON.stringify({ compilerOptions: { target: 'es2024' } }) });
  const root = copy({ 'tsconfig.json': JSON.stringify({ extends: '../shared/tsconfig.json' }) });
  expect(await failedBuild(root)).toContain('the pack uses ../shared/tsconfig.json, which no build would notice a change to');
  expect(revision(root)).toBe(revision(whole));
});

it('has a second build wait for the first, and find its work done', async () => {
  const root = copy({ 'src/rows.ts': HELD_COMPILER });
  const first = startBuild(root);
  await buildHeld(root);
  const second = startBuild(root);
  await settles(() => expect(second.output()).toContain('Waiting for'));
  letBuildGo(root);
  expect((await first.closed)[0], first.output()).toBe(0);
  expect((await second.closed)[0], second.output()).toBe(0);
  expect(first.output()).toContain('built in');
  expect(second.output()).toContain('dist/ is up to date');
});

// SIGINT is Ctrl-C. The build is in a module of the pack that never returns, which only a signal nothing listens for ends
it.each(['SIGKILL', 'SIGINT'] as const)(
  'leaves the dist there was when %s ends it, and the next build clears up after it',
  async (signal) => {
    const root = copy({ 'src/rows.ts': HELD_COMPILER });
    const killed = startBuild(root);
    await buildHeld(root);
    killed.child.kill(signal);
    await killed.closed;
    expect(revision(root)).toBe(revision(whole));
    expect(fs.existsSync(path.join(root, PACK_BUILD_STAGING_DIR))).toBe(true);

    letBuildGo(root);
    await build(root);
    expect(revision(root)).not.toBe(revision(whole));
    expect(fs.existsSync(path.join(root, PACK_BUILD_STAGING_DIR))).toBe(false);
  },
);

it('ends when it is done, though a module of the pack left something open', async () => {
  const root = copy({
    'src/rows.ts': "import { createServer } from 'node:net';\ncreateServer().listen(0, '127.0.0.1');\nexport default () => [];\n",
  });
  const build = startBuild(root);
  expect((await build.closed)[0], build.output()).toBe(0);
  expect(build.output()).toContain('built in');
});

// What a `pack.ts` defines is known by running it, which the build does in its own process
it('is ended by a signal while it runs a pack.ts, and ends by itself though that left something open', async () => {
  const root = copy();
  const definition = fs.readFileSync(path.join(root, 'pack.ts'), 'utf8');
  write(root, { 'pack.ts': `import './src/held.ts';\n${definition}`, 'src/held.ts': HELD_MODULE });

  const ended = startBuild(root);
  await buildHeld(root);
  ended.child.kill('SIGINT');
  expect((await ended.closed)[1], ended.output()).toBe('SIGINT');
  expect(revision(root)).toBe(revision(whole));

  letBuildGo(root);
  const finished = startBuild(root);
  expect((await finished.closed)[0], finished.output()).toBe(0);
  expect(revision(root)).not.toBe(revision(whole));
});

it("leaves all that a checkout's app takes from a build as it was when only a page changed", async () => {
  const root = copy({ 'src/features/memos/page.vue': '<template><button>Another page</button></template>\n' });
  await build(root);
  expect(windowScripts(root)).toContain('Another page');
  expect(backendRevision(root)).toBe(backendRevision(whole));
});

it('makes the same bytes whatever NODE_ENV the shell has', async () => {
  const root = copy();
  const revisions: string[] = [];
  for (const NODE_ENV of ['development', 'production']) {
    const { code, output } = await runCommand(process.execPath, [CLI, 'pack', 'build', '--force'], root, { env: { NODE_ENV } });
    expect(code, output).toBe(0);
    revisions.push(revision(root));
  }
  expect(revisions[1]).toBe(revisions[0]);
});

it("leaves the frontend out of a development build only where the app's dev server compiles it", async () => {
  const root = copy();
  await build(root, '--dev', '--force');
  expect(windowScripts(root)).toContain('Rows');

  vi.mocked(discoverDevPackFrontends).mockImplementation(() => [{ id: ID, feEntry: path.join(root, FRONTEND_ENTRY) }]);
  expect(await build(root, '--dev', '--force')).toContain("left out: the app's dev server compiles it from source");
  const standIn = pathToFileURL(path.join(dist(root), 'runtime/fe.js')).href;
  await expect(import(/* @vite-ignore */ standIn)).rejects.toThrow('only npm run dev and apack pack dev serve. Run "apack pack build"');
  // Everything else is there
  expect(readPackBuild(dist(root)).manifest.id).toBe(ID);
  expect(fs.existsSync(path.join(dist(root), 'runtime/index.cjs.map'))).toBe(true);

  // An app without a dev server has to have it, so that build isn't enough for one, and this one is for either
  expect(await build(root, '--dev', '--frontend')).not.toContain('left out');
  expect(fs.existsSync(path.join(dist(root), 'runtime/fe.js.map'))).toBe(true);
  expect(await build(root, '--dev')).toContain('up to date');
});

it("keeps a development build's definitions until something they are made from changes", async () => {
  // `./kind` means the folder's index for as long as there is no file of that name
  const root = copy({
    'src/row.ts': "import type { Kind } from './kind';\nexport interface Row { kind: Kind }\n",
    'src/kind/index.ts': "export type Kind = 'of a folder';\n",
  });
  const rows = () => readPackBuild(dist(root)).snapshot.dslDefinitions!.rows;
  await build(root, '--dev');
  expect(rows()).toContain('of a folder');
  vi.mocked(bundleDslDefs).mockClear();

  write(root, { 'src/features/memos/page.vue': '<template><button>Another page</button></template>\n' });
  expect(await build(root, '--dev')).toContain('kept: nothing they are made from changed');
  expect(bundleDslDefs).not.toHaveBeenCalled();
  expect(rows()).toContain('of a folder');

  write(root, { 'src/row.ts': "import type { Kind } from './kind';\nexport interface Row { kind: Kind; edited: true }\n" });
  await build(root, '--dev');
  expect(rows()).toContain('edited: true');

  write(root, { 'src/kind.ts': "export type Kind = 'of a file';\n" });
  await build(root, '--dev');
  expect(rows()).toContain('of a file');
});

it('makes the definitions of a whole build, and of a forced one, though there are some it could keep', async () => {
  const root = copy({ 'src/row.ts': 'export interface Row { edited: true }\n' });
  await build(root, '--dev');
  vi.mocked(bundleDslDefs).mockClear();
  await build(root);
  expect(bundleDslDefs).toHaveBeenCalledTimes(1);
  await build(root, '--dev', '--force');
  expect(bundleDslDefs).toHaveBeenCalledTimes(2);
});
