// What `apack pack add` writes into a `pack.ts` or a `feature.ts`: the new part where it belongs, and all that its author
// wrote as it was.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { contentFolder, openDefinition, openFeature, quoted, type Definition } from '../../src/commands/add/definition.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function pack(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apack-definition-'));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}
const read = (root: string, file = 'pack.ts') => fs.readFileSync(path.join(root, file), 'utf8');

/** What is in `definePack({ … })` once `change` was made to a pack that has `inside` there */
function changed(inside: string, change: (definition: Definition) => void): string {
  const root = pack({ 'pack.ts': `export default definePack({${inside}});\n` });
  const definition = openDefinition(root, 'pack.ts');
  change(definition);
  definition.save();
  return read(root).slice('export default definePack({'.length, -'});\n'.length);
}

it('adds to what is there, in the form it is written in', () => {
  const add = (definition: Definition) => definition.add(['features'], 'git');
  expect(changed('\n  features: {},\n', add)).toBe('\n  features: { git },\n');
  expect(changed('\n  features: { notes },\n', add)).toBe('\n  features: { notes, git },\n');
  expect(changed('\n  features: {\n    notes,\n  },\n  // last\n', add)).toBe('\n  features: {\n    notes,\n    git,\n  },\n  // last\n');
  // No comma after the last, and something said of it
  expect(changed('\n  features: {\n    notes // the first\n  }\n', add)).toBe('\n  features: {\n    notes, // the first\n    git,\n  }\n');
  expect(changed('\n  features: {\n    // none yet\n  },\n', add)).toBe('\n  features: {\n    // none yet\n    git,\n  },\n');
});

it('adds to a list, and writes one where there is none yet', () => {
  const append = (definition: Definition) => definition.append('scripts', 'greet');
  expect(changed("\n  id: 'demo',\n", append)).toBe("\n  id: 'demo',\n  scripts: [greet],\n");
  expect(changed(' scripts: [] ', append)).toBe(' scripts: [greet] ');
  expect(changed('\n  scripts: [notify],\n', append)).toBe('\n  scripts: [notify, greet],\n');
  expect(changed('\n  scripts: [\n    notify, // the first\n  ],\n', append)).toBe(
    '\n  scripts: [\n    notify, // the first\n    greet,\n  ],\n',
  );
  expect(() => changed(' scripts: [notify, greet] ', append)).toThrow('pack.ts already lists greet in its `scripts`');
  expect(() => changed(' scripts: shipped ', append)).toThrow('pack.ts takes its `scripts` from elsewhere (`shipped`)');
});

it('makes the objects on the way to it, and gives each part its line where one is too long', () => {
  const added = changed("\n  id: 'demo',\n", (definition) => {
    definition.add(['migrations', 'pack'], '0.2.0', 'pack_0_2_0');
    definition.add(['migrations', 'pack'], '0.3.0', 'pack_0_3_0');
    definition.add(['migrations'], 'app', '{}');
  });
  expect(added).toBe("\n  id: 'demo',\n  migrations: { pack: { '0.2.0': pack_0_2_0, '0.3.0': pack_0_3_0 }, app: {} },\n");

  const long = (name: string) => (definition: Definition) => definition.add(['content'], name, `'./src/content/${name}'`);
  const [first, second] = ['a-folder-with-a-rather-long-name', 'and-another-folder-with-a-long-name'];
  expect(
    changed('\n  content: {},\n', (definition) => {
      long(first)(definition);
      long(second)(definition);
    }),
  ).toBe(`\n  content: {\n    '${first}': './src/content/${first}',\n    '${second}': './src/content/${second}',\n  },\n`);
});

it('refuses what it would have to guess, and leaves the file as it was', () => {
  const refused = (inside: string, at: string[], name: string) => () => changed(inside, (definition) => definition.add(at, name));
  expect(refused(' features: { notes } ', ['features'], 'notes')).toThrow('pack.ts already has features.notes');
  expect(refused(' features: { "notes": notes } ', ['features'], 'notes')).toThrow('pack.ts already has features.notes');
  expect(refused(' features ', ['features'], 'notes')).toThrow(
    'pack.ts takes its `features` from elsewhere (`features`), so add this one there',
  );
  expect(refused(' features() {} ', ['features'], 'notes')).toThrow('`features` is written as a function');

  const root = pack({ 'pack.ts': 'export default definePack(all);\n' });
  expect(() => openDefinition(root, 'pack.ts').add([], 'x')).toThrow("pack.ts doesn't say what it defines in one object");
});

it('imports a module of the pack from where it is, after what is imported already', () => {
  const root = pack({
    'pack.ts': "// Mine\nimport { definePack } from '@apackdev/sdk/define';\n\nexport default definePack({ features: {} });\n",
    'src/features/notes/feature.ts': 'export const notes = defineFeature({});\n',
  });
  const definition = openDefinition(root, 'pack.ts');
  definition.import('notes', 'src/features/notes/feature.ts');
  definition.save();
  expect(read(root)).toMatch(/^\/\/ Mine\nimport .*;\nimport \{ notes \} from '\.\/src\/features\/notes\/feature\.ts';\n\nexport/);

  const feature = openDefinition(root, 'src/features/notes/feature.ts');
  feature.import('used', 'src/used.ts');
  feature.save();
  expect(read(root, feature.file)).toBe("import { used } from '../../used.ts';\n\nexport const notes = defineFeature({});\n");
});

it("finds the feature to add to: the one asked for, or the pack's first", () => {
  const root = pack({
    'pack.ts': 'export default definePack({ features: { notes, git } });\n',
    'src/features/notes/feature.ts': '',
    'src/features/git/feature.ts': '',
  });
  expect(openFeature(root, undefined)).toMatchObject({ id: 'notes', file: 'src/features/notes/feature.ts' });
  expect(openFeature(root, 'git').id).toBe('git');
  expect(() => openFeature(root, 'library')).toThrow('pack.ts lists no feature "library". It has: notes, git');
  expect(() => openFeature(pack({ 'pack.ts': 'export default definePack({ features: {} });\n' }), undefined)).toThrow(
    'This pack has no feature yet to add this to. Add one first: apack pack add feature',
  );
});

it('finds the folder the pack keeps its content of a kind in, and names one where there is none', () => {
  const folderOf = (inside: string) => {
    const root = pack({ 'pack.ts': `export default definePack({${inside}});\n` });
    return [contentFolder(root, 'documents'), read(root)];
  };
  expect(folderOf(" content: { documents: './src/templates' } ")[0]).toEqual({ folder: 'src/templates', added: false });
  expect(folderOf(" content: { documents: { path: './src/templates', onUserEdit: 'offer' } } ")[0]).toEqual({
    folder: 'src/templates',
    added: false,
  });
  expect(folderOf(" id: 'demo' ")).toEqual([
    { folder: 'src/content/documents', added: true },
    "export default definePack({ id: 'demo', content: { documents: './src/content/documents' } });\n",
  ]);
  expect(() => folderOf(' content: { documents: folder } ')).toThrow("pack.ts doesn't write out where its documents are");
});

it('writes text as code that says the same', () => {
  for (const text of ['Notes', `the user's "own"`, 'one\ntwo', 'C:\\notes', '${not} `code`']) {
    expect(quoted(text)).toMatch(/^'.*'$/);
    // oxlint-disable-next-line no-eval -- what is asked is what the code says when it runs
    expect((0, eval)(quoted(text))).toBe(text);
  }
});
