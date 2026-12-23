import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { packFixture } from '@apackdev/sdk/testing/pack-fixture';
import { startTestRuntime } from '@apackdev/sdk/testing';
import { REPO_ROOT } from '@apackdev/host/build/packages-built';
import { createPackRegistry, readPackBuild, stagePack } from '@apackdev/host/packs';
import { loadSingleExternalPack } from '@apackdev/host/packs/runtime';
import { buildPack } from '../_support/pack-builds.ts';

startTestRuntime({ appVersion: '1.0.0' });
const roots: string[] = [];
afterEach(() => {
  roots.splice(0).forEach((root) => fs.rmSync(root, { recursive: true, force: true }));
  delete (globalThis as Record<string, unknown>).__ownDeclarationsLoaded;
});

it('keeps a declaration named like a prototype member through the build, an install without source and the runtime', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-own-declarations-'));
  roots.push(root);
  const own = <T>(value: T) => Object.fromEntries([['__proto__', value]]);
  packFixture({
    at: root,
    nodeModules: path.join(REPO_ROOT, 'node_modules'),
    manifest: {
      id: 'own-declarations',
      name: 'Own declarations',
      data: { entities: { Untyped: {} } },
      features: {
        notes: {
          description: 'Store notes.',
          entities: { Note: { shape: 'src/shape.ts#NoteShape' } },
          services: own('src/service.ts#service'),
        },
      },
      lifecycle: { onInit: 'src/lifecycle.ts#onInit' },
      extensions: { appExtensions: own('src/View.vue') },
    },
    files: {
      'src/shape.ts': 'throw new Error("Shape module executed"); export interface NoteShape { title: string }',
      'src/service.ts': 'export const service = { marker: "owned service" };',
      'src/lifecycle.ts': '(globalThis as Record<string, unknown>).__ownDeclarationsLoaded = true; export const onInit = () => {};',
      'src/View.vue': '<template><div>Owned view</div></template>',
    },
  });
  await buildPack(root);
  const packs = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-own-installed-'));
  roots.push(packs);
  const installed = path.join(packs, 'own-declarations');
  stagePack(root, installed);
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  const { manifest } = readPackBuild(installed).snapshot;
  expect(manifest.features?.notes.services).toEqual(own('src/service.ts#service'));
  expect(manifest.extensions?.appExtensions).toEqual(own('src/View.vue'));
  expect((globalThis as Record<string, unknown>).__ownDeclarationsLoaded).toBeUndefined();
  const loaded = loadSingleExternalPack(createPackRegistry(), installed);
  if ('problem' in loaded) throw new Error(loaded.problem);
  expect((globalThis as Record<string, unknown>).__ownDeclarationsLoaded).toBe(true);
  expect(Object.hasOwn(loaded.registration.services!, '__proto__')).toBe(true);
  expect(loaded.registration.services!['__proto__']).toMatchObject({ marker: 'owned service' });
  expect(fs.existsSync(path.join(installed, 'src'))).toBe(false);
});
