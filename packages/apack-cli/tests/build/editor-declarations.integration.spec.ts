import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { pathToFileURL } from 'node:url';
import { createFePackRegistry, createPackFrontends } from '@apackdev/host/fe';
import { readPackBuild } from '@apackdev/host/packs';
import { buildPack } from '../_support/pack-builds.ts';

const roots: string[] = [];
afterEach(() => {
  roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true }));
});

it('builds declared editor members, then reads and loads a copy of the build without its source', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-editor-declarations-'));
  roots.push(root);
  const extensions = {
    textEditor: {
      suggestions: {
        extensions: { mention: 'src/editor.ts#Mention' },
        popups: { mentions: 'src/Popup.vue' },
        isSuggestionActive: 'src/editor.ts#isSuggestionActive',
      },
    },
    appExtensions: { welcome: 'src/Welcome.vue' },
  };
  packFixture({
    at: root,
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    manifest: { id: 'editor-pack', name: 'Editor pack', features: {}, extensions },
    files: {
      'src/editor.ts': `import { Extension } from '@tiptap/core';
import type { EditorState } from '@tiptap/pm/state';
export const Mention = Extension.create({ name: 'mention' });
export function isSuggestionActive(state: EditorState): boolean { return state.selection.empty; }`,
      'src/Popup.vue': '<template><div>Suggestions</div></template>',
      'src/Welcome.vue': '<template><div>Welcome</div></template>',
    },
  });
  await buildPack(root);
  const built = readPackBuild(path.join(root, 'dist'));
  expect(built.snapshot.manifest.extensions).toEqual(extensions);
  const entry = fs.readFileSync(path.join(root, 'src/__generated__/pack-entry-fe.ts'), 'utf8');
  expect(entry).toContain('Mention as __editor_0');
  expect(entry).toContain('isSuggestionActive as __editor_2');
  expect(fs.existsSync(path.join(root, 'dist/runtime/fe.js'))).toBe(true);

  const installed = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-editor-installed-'));
  roots.push(installed);
  fs.cpSync(path.join(root, 'dist'), path.join(installed, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(root, 'apack.json'), path.join(installed, 'apack.json'));
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  expect(readPackBuild(path.join(installed, 'dist')).snapshot.manifest.extensions).toEqual(extensions);
  // Only the host supplies shared dependencies
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(installed, 'node_modules'), 'dir');
  const { default: registration } = await import(/* @vite-ignore */ pathToFileURL(path.join(installed, 'dist/runtime/fe.js')).href);
  const packs = createFePackRegistry();
  const frontends = createPackFrontends(
    {
      importModule: async () => ({ default: registration }),
      styles: {
        prepare() {
          throw new Error('This fixture declares no stylesheet');
        },
        remove() {},
      },
    },
    packs,
  );
  const { manifest, declarationRevision } = built.snapshot;
  await frontends.load({
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    manifest,
    declarationRevision,
    buildRevision: built.revision,
    registrationId: 'accepted-runtime',
    feEntry: 'runtime/fe.js',
  });
  expect(packs.appExtension('welcome')).toBe(registration.appExtensions.welcome);
  frontends.unload(manifest.id);
  expect(packs.appExtension('welcome')).toBeUndefined();
  expect(fs.existsSync(path.join(installed, 'src'))).toBe(false);
});
