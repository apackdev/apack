// What a build says of a definition that the pack's own files contradict, before a generated file or a window has to.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { defineFeature, definePack, entity, object, relation, text, type Pack } from '@apackdev/sdk/define';
import { frontendModulesOf } from '@apackdev/sdk/framework';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { definitionProblems, undefinedParts } from '../../src/pack/checks.ts';

let root: string;
const write = (files: Record<string, string>) => {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-definition-'));
  write(files);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A pack whose files are as its definition says */
const files = {
  'pack.ts': "export default definePack({ id: 'mine', features: { notes } });",
  'src/settings.ts': "export const assistant = { name: text({ default: '' }) };",
  'src/features/notes/feature.ts': 'export const notes = defineFeature({});',
  'src/features/notes/entities.ts': [
    "import { entity } from '@apackdev/sdk/define';",
    'export const Note = entity({ title: text() });',
    'export type Note = RowOf<typeof Note>;',
    'const relations = { mentions: relation() };',
    'export { relations };',
  ].join('\n'),
  'src/features/notes/page.vue': '<template />',
  'src/features/notes/fe/use-notes.ts': 'export default () => [];',
  'src/pages/welcome.md': 'Hello',
  'src/help/index.md': '# Help',
};
const Note = entity({ title: text() });
const notes = defineFeature({
  description: 'Notes',
  entities: { Note },
  relations: { mentions: relation() },
  surface: { label: 'Notes', icon: 'Notebook', page: './page.vue' },
  references: { types: {}, categories: { notes: { label: 'Notes', icon: 'Notebook', useItems: './fe/use-notes.ts' } } },
});

/** The problems of a pack as a build reads it: with the files its definition is in */
function problems({ definition }: Pack = definePack({ ...pack, features: { notes } })): string[] {
  const features = Object.fromEntries(
    Object.entries(definition.features).map(([id, feature]) => [
      id,
      { ...feature, file: path.join(root, 'src/features', id, 'feature.ts') },
    ]),
  );
  const read: Pack = { definition: { ...definition, features }, file: path.join(root, 'pack.ts') };
  return definitionProblems(root, read, frontendModulesOf(read));
}
const pack = {
  id: 'mine',
  name: 'Mine',
  settings: { assistant: { title: 'Assistant', fields: { name: text({ default: '' }) } } },
  documents: './src/pages',
  help: './src/help',
} as const;

it('has nothing to say of a pack whose files are as its definition says', () => {
  expect(problems()).toEqual([]);
});

describe('a feature', () => {
  it('has to be in the folder of its id', () => {
    const boards = { ...notes, file: path.join(root, 'src/features/notes/feature.ts') };
    write({ 'pack.ts': "export default definePack({ id: 'mine', features: { boards } });" });
    expect(definitionProblems(root, { definition: { ...pack, features: { boards } }, file: path.join(root, 'pack.ts') }, [])).toEqual([
      'The feature boards has to be in src/features/boards/feature.ts',
    ]);
  });

  it('has to export what the doors look for under its own name, where a type is no value', () => {
    write({
      'src/features/notes/feature.ts': 'export const note = defineFeature({});',
      'src/features/notes/entities.ts': 'export type Note = RowOf<typeof Note>;',
    });
    expect(problems()).toEqual([
      expect.stringMatching(/notes\/feature\.ts has to export `notes`/),
      expect.stringMatching(/notes\/entities\.ts has to export `Note`/),
      expect.stringMatching(/notes\/entities\.ts has to export `relations`/),
    ]);
  });

  it('may spread what it stores over modules of its own, and lists every entity among them', () => {
    write({
      'src/features/notes/entities.ts': "export * from './be/tags.ts';\nexport { Note, relations } from './be/note.ts';",
      'src/features/notes/be/tags.ts': 'export const Tag = entity({ label: text() });',
    });
    expect(problems()).toEqual([expect.stringMatching(/exports the entity Tag, and src\/features\/notes\/feature\.ts doesn't list it/)]);
  });

  it('has the events that flows start on in flow-events.ts, and lists them', () => {
    write({ 'src/features/notes/flow-events.ts': 'export const flowEvents = { noteAdded: object({}) };' });
    expect(problems()).toEqual(["src/features/notes/feature.ts doesn't list the `flowEvents` of src/features/notes/flow-events.ts"]);
    const announcing = { ...notes, definition: { ...notes.definition, flowEvents: { noteAdded: object({}) } } };
    const announced = definePack({ ...pack, features: { notes: announcing } });
    expect(problems(announced)).toEqual([]);
    fs.rmSync(path.join(root, 'src/features/notes/flow-events.ts'));
    expect(problems(announced)).toEqual([expect.stringMatching(/notes\/flow-events\.ts has to export `flowEvents`/)]);
  });
});

it('finds the settings of a group in src/settings.ts', () => {
  fs.rmSync(path.join(root, 'src/settings.ts'));
  expect(problems()).toEqual([expect.stringMatching(/src\/settings\.ts has to export `assistant`/)]);
});

it('says which file a definition names that is not there, is not a module, or is not the pack’s', () => {
  fs.rmSync(path.join(root, 'src/features/notes/page.vue'));
  for (const folder of ['src/pages', 'src/help']) fs.rmSync(path.join(root, folder), { recursive: true });
  write({ 'src/features/notes/fe/use-notes.ts': 'export const useNotes = () => [];' });
  expect(problems(definePack({ ...pack, features: { notes }, appExtensions: { welcome: '../other/Welcome.vue' } }))).toEqual([
    "features.notes.surface.page names src/features/notes/page.vue, which doesn't exist",
    'features.notes.references.categories.notes.useItems names src/features/notes/fe/use-notes.ts, which has no default export',
    'appExtensions.welcome names ../other/Welcome.vue, which is outside the pack',
    "documents names src/pages, which doesn't exist",
    "help names src/help, which doesn't exist",
  ]);
});

it('says which part is undefined, as one is that comes from a module still being read', () => {
  const later = undefined as never;
  const { definition } = notes;
  const holed = { ...notes, definition: { ...definition, system: later, commands: { add: () => {}, remove: later } } };
  expect(undefinedParts({ definition: { ...pack, help: undefined, features: { notes: holed, boards: later } } })).toEqual([
    expect.stringMatching(/^help is undefined/),
    expect.stringMatching(/^features\.notes\.system is undefined/),
    expect.stringMatching(/^features\.notes\.commands\.remove is undefined/),
    expect.stringMatching(/^features\.boards is undefined/),
  ]);
  expect(undefinedParts({ definition: { ...pack, features: { notes } } })).toEqual([]);
});
