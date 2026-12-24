// @vitest-environment node
// A window that loads Monaco as it starts is one import away, in this package, the kit or a pack, so the build refuses
// it. Each case is a small build of its own over a package of that name.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { build, type Rollup } from 'vite';
import { loadedOnDemand } from '../scripts/start-graph.ts';

let root: string;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'start-graph-')));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function bundle(files: Record<string, string>, output: Rollup.OutputOptions = {}, entries = ['main.js']) {
  const monaco = 'node_modules/monaco-editor';
  const all = {
    [`${monaco}/package.json`]: '{ "name": "monaco-editor", "main": "main.js" }',
    [`${monaco}/main.js`]: "export const editor = 'monaco';",
    [`${monaco}/worker.js`]: "self.onmessage = () => self.postMessage('worked');",
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [loadedOnDemand('monaco-editor')],
    build: {
      write: false,
      modulePreload: false,
      rollupOptions: { input: entries.map((entry) => path.join(root, entry)), output, preserveEntrySignatures: 'exports-only' },
    },
  });
}

it('takes a package that is loaded later, its workers, and an entry of its own', async () => {
  const files = {
    'main.js':
      "import Worker from 'monaco-editor/worker.js?worker';\nwindow.open = () => import('monaco-editor').then(() => new Worker());",
    'pack.js': "export const later = () => import('monaco-editor');",
  };
  await expect(bundle(files, {}, ['main.js', 'pack.js', 'node_modules/monaco-editor/main.js'])).resolves.toBeDefined();
});

it('refuses one that an entry imports, and names the modules it comes through', async () => {
  const files = {
    'main.js': "import './kit.js';",
    'kit.js': "import { label } from './label.js';\nconsole.log(label);",
    'label.js': "import { editor } from 'monaco-editor';\nexport const label = editor;",
  };
  const chain = [...Object.keys(files), 'node_modules/monaco-editor/main.js'].map((file) => path.join(root, file)).join(' imports ');
  await expect(bundle(files)).rejects.toThrow(`as a window starts: ${chain}.`);
});

it('refuses one that is loaded later from a file the window starts with', async () => {
  const files = { 'main.js': "import './kit.js';\nwindow.open = () => import('monaco-editor');", 'kit.js': "console.log('kit');" };
  const together = { manualChunks: (id: string) => (/kit|monaco/.test(id) ? 'together' : undefined) };
  await expect(bundle(files, together)).rejects.toThrow(/in the chunk assets\/together-.*\.js with .*kit\.js/);
});
