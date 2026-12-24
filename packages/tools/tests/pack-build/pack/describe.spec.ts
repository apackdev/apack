// A pack as its tests read it: imported from its `pack.ts`, with nothing built and no page opened.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { defineAction, defineFeature, definePack, entity, text } from '@apackdev/sdk/define';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeImportedPack } from '../../../src/pack-build/pack/describe.ts';

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-imported-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mine', version: '1.2.0' }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const notes = defineFeature({
  description: 'Notes',
  entities: { Note: entity({ title: text() }) },
  surface: { label: 'Notes', icon: 'Notebook', page: './page.vue' },
});
const pack = definePack({ id: 'mine', name: 'Mine', features: { notes }, documents: './src/content/pages' });

it('describes it whole, though nothing says which file a feature is in', () => {
  const { manifest, content, documents } = describeImportedPack(root, pack);
  expect(manifest).toMatchObject({ id: 'mine', version: '1.2.0', features: { notes: { entities: { Note: {} } } } });
  // The page is known to be there, which is all that a test asks of it
  expect(manifest.features.notes.surface).toEqual({ label: 'Notes', icon: 'Notebook', page: true });
  expect(content).toEqual({ packId: 'mine', sources: {} });
  expect(documents).toBe('src/content/pages');
});

it('takes the text of a script as it was written, though what loads a test has changed it', () => {
  const host = defineAction({ id: 'host', label: 'Host', run: async () => (await import('node:os')).hostname() });
  const { manifest } = describeImportedPack(root, definePack({ ...pack.definition, scripts: [host] }));
  expect(manifest.scripts?.[0]?.code).toMatch(/^return \(await import\(['"]node:os['"]\)\)\.hostname\(\);$/);
});

it('takes it at its word where only its build looks further: at its page, its help and what a script names', () => {
  const given = 'from outside';
  const say = defineAction({ id: 'say', label: 'Say', run: () => given });
  const { manifest } = describeImportedPack(root, definePack({ ...pack.definition, help: './nowhere', scripts: [say] }));
  expect(manifest).toMatchObject({ help: true, scripts: [{ id: 'say', code: 'return given;' }] });
});

it('says that the version is missing, which is the only thing that a definition has from another file', () => {
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mine' }));
  expect(() => describeImportedPack(root, pack)).toThrow('package.json has to say the version of the pack');
});

it('says which part is undefined, as one is that comes from a module still being read', () => {
  const later = undefined as never;
  const holed = { ...notes, definition: { ...notes.definition, system: later, commands: { add: () => {}, remove: later } } };
  const features = { notes: holed, boards: later };
  const problems = [
    expect.stringMatching(/^help is undefined/),
    expect.stringMatching(/^features\.notes\.system is undefined/),
    expect.stringMatching(/^features\.notes\.commands\.remove is undefined/),
    expect.stringMatching(/^features\.boards is undefined/),
  ];
  expect(() => describeImportedPack(root, { definition: { ...pack.definition, help: later, features } })).toThrow(
    expect.objectContaining({ problems }),
  );
});
