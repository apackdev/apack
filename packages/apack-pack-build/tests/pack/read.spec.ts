// A pack as its tests read it: imported from its `pack.ts`, with nothing built and no page opened.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { defineAction, defineFeature, definePack, entity, text } from '@apackdev/sdk/define';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { describeImportedPack } from '../../src/pack/read.ts';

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
const pack = definePack({ id: 'mine', name: 'Mine', features: { notes }, content: { documents: './src/content/pages' } });

it('describes it whole, though nothing says which file a feature is in', () => {
  const { manifest, content } = describeImportedPack(root, pack);
  expect(manifest).toMatchObject({ id: 'mine', version: '1.2.0', definition: { features: { notes: { entities: { Note: {} } } } } });
  // The page is known to be there, which is all that a test asks of it
  expect(manifest.features?.notes.surface).toMatchObject({ label: 'Notes', canvas: 'features/notes/surface/page' });
  expect(content.sources.documents).toMatchObject({ path: 'src/content/pages' });
});

it('takes the text of a script as it was written, though what loads a test has changed it', () => {
  const host = defineAction({ id: 'host', label: 'Host', run: async () => (await import('node:os')).hostname() });
  const { manifest } = describeImportedPack(root, definePack({ ...pack.definition, scripts: [host] }));
  expect(manifest.definition?.scripts?.[0]?.code).toMatch(/^return \(await import\(['"]node:os['"]\)\)\.hostname\(\);$/);
});

it('says what keeps it from being a pack', () => {
  expect(() => describeImportedPack(root, definePack({ id: 'mine', name: 'Mine', features: { notes: undefined as never } }))).toThrow(
    /features\.notes is undefined/,
  );
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'mine' }));
  expect(() => describeImportedPack(root, pack)).toThrow('package.json has to say the version of the pack');
});
