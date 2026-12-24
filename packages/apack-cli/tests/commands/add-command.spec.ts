// `apack pack add command` and `add document` both write a markdown document into the pack's content — the
// friction they remove is the folder, its line in `pack.ts` and the frontmatter convention, none of which
// is the thing being added. They share `content-document.ts`; what differs is the SDK content key and the body.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { addCommand } from '../../src/commands/add/command.ts';
import { openDefinition } from '../../src/commands/add/definition.ts';
import { addDocument } from '../../src/commands/add/document.ts';
import { addAction, addPrompt } from '../../src/commands/add/script.ts';
import { addFlow } from '../../src/commands/add/flow.ts';

/** A pack with no feature, and `content` where it has some */
function pack(content?: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'add-command-'));
  const parts = ["id: 'memo-pack'", "name: 'Memos'", 'features: {}', ...(content ? [`content: ${content}`] : [])];
  fs.writeFileSync(
    path.join(root, 'pack.ts'),
    `import { definePack } from '@apackdev/sdk/define';\n\nexport default definePack({\n${parts.map((part) => `  ${part},\n`).join('')}});\n`,
  );
  return root;
}
/** What `pack.ts` says of the pack's content */
const contentOf = (root: string) => openDefinition(root, 'pack.ts').read(['content'])?.getText();
const read = (root: string, file: string) => fs.readFileSync(path.join(root, file), 'utf-8');

// The key is the SDK's, so a pack with no dependencies at all can ship a command
it("names the folder of the SDK's commands in pack.ts, and writes the document", async () => {
  const root = pack();

  await addCommand(['standup', '--placeholder', 'Topic'], root);

  expect(contentOf(root)).toBe("{ commands: './src/content/commands' }");
  expect(read(root, 'src/content/commands/commands.md')).toBe('---\nname: Commands\n---\n<!-- section:field -->\n**standup**: Topic\n');
});

// A pack keeps its commands in one folder, so a second one joins those it has, wherever that is
it('writes a second document into the folder the pack already names', async () => {
  const kept = "{ commands: { path: './src/content/slash', onUserEdit: 'offer' } }";
  const root = pack(kept);

  await addCommand(['retro', '--document', 'team'], root);

  expect(contentOf(root)).toBe(kept);
  expect(read(root, 'src/content/slash/team.md')).toContain('**retro**: Arguments');
});

// A command is one line of a document, so a second one joins the field section rather than becoming a
// document of its own — which is what lets a caller add several without editing markdown in between
it('appends a command to a document that is already there', async () => {
  const root = pack();
  await addCommand(['standup', '--placeholder', 'Topic'], root);

  await addCommand(['retro', '--placeholder', 'Sprint'], root);

  expect(read(root, 'src/content/commands/commands.md')).toBe(
    '---\nname: Commands\n---\n<!-- section:field -->\n**standup**: Topic\n**retro**: Sprint\n',
  );
});

// The field section's span ends where the next marker starts, so the line lands inside it
it('appends inside the field section of a document that has others', async () => {
  const root = pack();
  const file = path.join(root, 'src/content/commands/commands.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '---\nname: Commands\n---\n<!-- section:field -->\n**standup**: Topic\n\n<!-- section:text -->\nNotes.\n');

  await addCommand(['retro'], root);

  expect(read(root, 'src/content/commands/commands.md')).toBe(
    '---\nname: Commands\n---\n<!-- section:field -->\n**standup**: Topic\n**retro**: Arguments\n<!-- section:text -->\nNotes.\n',
  );
});

it('refuses a command the document already defines', async () => {
  const root = pack();
  await addCommand(['standup'], root);

  await expect(addCommand(['standup'], root)).rejects.toThrow('already defines "/standup"');
});

// A document with no field section holds no commands, so the caller means a different document
it('refuses a document with no field section', async () => {
  const root = pack();
  const file = path.join(root, 'src/content/commands/commands.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '---\nname: Commands\n---\n<!-- section:text -->\nProse only.\n');

  await expect(addCommand(['retro'], root)).rejects.toThrow(/no .*section:field.* section/);
});

// Default-setup's own command documents live a folder down, so the scaffold has to be able to put one there
it('nests a document in the folder it is given, which the compiler reads as a collection', async () => {
  const root = pack();

  await addCommand(['standup', '--folder', 'internal'], root);

  expect(read(root, 'src/content/commands/internal/commands.md')).toContain('**standup**: Arguments');
});

it('refuses a folder that is not a name', async () => {
  const root = pack();

  await expect(addCommand(['standup', '--folder', '../escaped'], root)).rejects.toThrow(/Folder name must be lowercase/);
});

it("writes a document the same way, and names the folder of the SDK's documents", async () => {
  const root = pack();

  await addDocument(['getting-started', '--folder', 'guides'], root);

  expect(contentOf(root)).toBe("{ documents: './src/content/documents' }");
  const body = read(root, 'src/content/documents/guides/getting-started.md');
  expect(body).toContain('name: Getting Started');
  expect(body).toContain('<!-- section:text -->');
});

// Each kind has its folder, and adding one kind says nothing of another's
it('keeps what the pack says of its other content', async () => {
  const root = pack("{ commands: './src/content/commands' }");

  await addDocument(['notes'], root);

  expect(contentOf(root)).toBe("{ commands: './src/content/commands', documents: './src/content/documents' }");
});

// These are mostly run by an agent, which has the content in hand: scaffolding boilerplate for it to edit
// afterwards would be two steps where one does
it('writes the body it is given, in the section it is given', async () => {
  const root = pack();

  await addDocument(['runbook', '--content', 'Restart the API, then reload the pack.', '--section', 'code'], root);

  expect(read(root, 'src/content/documents/runbook.md')).toBe(
    '---\nname: Runbook\ntags: [default]\n---\n<!-- section:code -->\nRestart the API, then reload the pack.\n',
  );
});

// Without content it explains the convention instead, which is what a person opening the file needs
it('explains the section convention when given no body', async () => {
  const root = pack();

  await addDocument(['notes'], root);

  expect(read(root, 'src/content/documents/notes.md')).toContain('A `<!-- section:<type> -->` marker starts a section');
});

// What the pack ships as code is a list in `pack.ts`, which each of these adds its own to
it('lists the scripts and flows it writes in what the pack ships', async () => {
  const root = pack();
  await addPrompt(['greet'], root);
  await addAction(['say-it', '--category', 'speech'], root);
  await addFlow(['every-morning'], root);
  const definition = read(root, 'pack.ts');
  expect(definition).toContain('scripts: [greet, sayIt]');
  expect(definition).toContain('flows: [everyMorningFlow]');
  for (const [name, file] of [
    ['greet', 'scripts/greet'],
    ['sayIt', 'scripts/say-it'],
    ['everyMorningFlow', 'flows/every-morning'],
  ]) {
    expect(definition).toContain(`import { ${name} } from './src/${file}.ts';`);
    expect(read(root, `src/${file}.ts`)).toContain(`export const ${name} = define`);
  }
  expect(read(root, 'src/scripts/greet.ts')).toContain("category: 'memo-pack'");
  expect(read(root, 'src/scripts/say-it.ts')).toContain("category: 'speech'");

  // A second of one name would be two of one id
  await expect(addAction(['greet'], root)).rejects.toThrow('pack.ts already lists greet in its `scripts`');
});
