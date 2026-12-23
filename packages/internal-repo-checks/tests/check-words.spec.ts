import { expect, it } from 'vitest';
import { retiredNames } from '../../../scripts/check-words.ts';

it('finds what surfaces, and what packs add to the text editor, were called', () => {
  const text = [
    '`openPlugin` opens one',
    'const id = event.pluginId;',
    "{ type: 'SELECT_PLUGIN_BY_SHELL' }",
    'type PackPluginEvents = {};',
  ];
  expect(retiredNames('a.md', [...text, 'a TiptapPluginSchema', 'const x = __plugin_notes;'].join('\n'))).toEqual([
    'a.md:1: openPlugin',
    'a.md:2: pluginId',
    'a.md:3: SELECT_PLUGIN_BY_SHELL',
    'a.md:4: PackPluginEvents',
    'a.md:5: TiptapPluginSchema',
    'a.md:6: __plugin_notes',
  ]);
});

// A pattern that reached one of these would have a library's class renamed, or a command another program does not have
it.each([
  "new PluginKey<SearchState>('search')",
  'addProseMirrorPlugins() { return [new Plugin({})]; }',
  "import { type Plugin } from 'vite';",
  'plugins: [vue(), hostSharedModulesPlugin()]',
  "'eslint-plugin-vue', '@vitejs/plugin-vue', pluginOxlint",
  "run(['plugin', 'install', plugin, '--plugin-dir', pluginDir])",
])('leaves another program its own word: %s', (line) => {
  expect(retiredNames('a.ts', line)).toEqual([]);
});
