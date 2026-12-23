// A pack that its `pack.ts` defines, taken by the app: what its build wrote down of it, and the code it holds.
import { describeImportedPack } from '@apackdev/pack-build';
import { _declarationRevision } from '@apackdev/pack-format';
import { defineFeature, definePack, entity, relation, text, type AnyFeature } from '@apackdev/sdk/define';
import { state } from '@apackdev/state';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, onTestFinished } from 'vitest';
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
const definition = {
  id: 'mine',
  name: 'Mine',
  content: {
    documents: './src/content/pages',
    notes: { path: './src/content/notes', format: { format: 'json', entity: 'Note', identity: ['title'] } },
  },
} as const;
const pack = definePack({ ...definition, features: { notes, board } });

/** The app with the pack in it, and what its build said of it */
function load() {
  const { manifest, entityDestinations: _, eventContracts } = describeImportedPack(root, pack);
  const declarationRevision = _declarationRevision(manifest);
  const registry = createPackRegistry();
  registry.catalog.setSources([{ manifest, dir: root, declarationRevision, eventContracts }]);
  const registration = bindPack(manifest.definition!, pack, declarationRevision);
  registry.registerPack(registration, {
    id: 'mine',
    name: 'Mine',
    version: '1.2.0',
    dir: root,
    manifest,
    declarationRevision,
    eventContracts,
  });
  onTestFinished(() => registry.unregisterPack('mine'));
  return { registry, manifest };
}

it('runs what the pack defines, under the names its manifest gives', () => {
  const { registry } = load();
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
  const { registry } = load();
  expect(registry.getPackRegistration('mine')?.appliers?.map(({ key }) => key)).toEqual(['documents', 'notes']);
});

it('refuses code that is another build’s, before any of it runs', () => {
  const { manifest } = describeImportedPack(root, pack);
  const { views: _, ...without } = notes.definition;
  const older: AnyFeature = { ...notes, definition: without };
  expect(() => bindPack(manifest.definition!, definePack({ ...definition, features: { notes: older, board } }), 'x')).toThrow(
    /notes.*views/,
  );
});
