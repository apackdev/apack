// A pack that its `pack.ts` defines, taken by the app: what its build wrote down of it, and the code it holds.
import { describeImportedPack } from '@apackdev/pack-build';
import { defineFeature, definePack, entity, relation, text, type AnyFeature } from '@apackdev/sdk/define';
import { state } from '@apackdev/state';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { bindPack } from '../../src/packs/bind.ts';
import { createPackRegistry } from '../../src/packs/registry.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-bind-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mine', version: '1.2.0' }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const machine = state<{ data: { n: number } }, { type: 'RUN' }, { count: { args: object; answer: number } }>()({
  data: { n: 0 },
  on: { RUN: () => undefined },
  answers: { count: () => 1 },
});
const count = () => 1;
const notes = defineFeature({
  description: 'Notes',
  designation: 'notes',
  entities: { Note: entity({ title: text({ default: '' }) }) },
  relations: { mentions: relation() },
  roles: ['daily'],
  views: { all: () => [] },
  commands: { rename: () => null },
  services: { counting: { count } },
  surface: { label: 'Notes', icon: 'Notebook', page: './page.vue' },
});
const board = defineFeature({ description: 'A board', system: machine });
const json = { format: 'json', entity: 'Note', identity: ['title'] } as const;
const definition = {
  id: 'mine',
  name: 'Mine',
  content: { notes: { path: './src/content/notes.json', format: json }, examples: { path: './src/content/examples.json', format: json } },
} as const;
const pack = definePack({ ...definition, features: { notes, board } });

/** The app with the pack in it */
function load() {
  const { manifest } = describeImportedPack(root, pack);
  const registry = createPackRegistry();
  registry.registerPack({ manifest, registration: bindPack(manifest, pack), dir: root });
  return registry;
}

it('runs what the pack defines, under the names its manifest gives', () => {
  const registry = load();
  expect(registry.systemIds()).toContain('mine/board');
  expect(registry.surfaceIds()).toContain('mine/notes');
  expect(registry.getRegisteredEntityTypes()).toContain('Note');
  expect(registry.getRegisteredRelationKinds()).toContain('mentions');
  expect(registry.getRegisteredRoles()).toContain('daily');
  expect(registry.getRowRules('Note')).toMatchObject({ required: ['title'] });
  expect(registry.getRegisteredServices()).toMatchObject({ counting: { count } });
  expect(registry.getPackRegistration('mine')?.features?.notes).toMatchObject({ designation: 'notes' });
});

it('writes its content with what the manifest says of each part', () => {
  const registry = load();
  expect(registry.getPackRegistration('mine')?.appliers?.map(({ key }) => key)).toEqual(['notes', 'examples']);
});

it('refuses code that is another build’s, before any of it runs', () => {
  const { manifest } = describeImportedPack(root, pack);
  const { views: _, ...without } = notes.definition;
  const older: AnyFeature = { ...notes, definition: without };
  expect(() => bindPack(manifest, definePack({ ...definition, features: { notes: older, board } }))).toThrow(/notes.*views/);
});
