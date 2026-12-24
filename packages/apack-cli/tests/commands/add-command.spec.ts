// What `apack pack add` writes of a pack's content: a file in the folder `pack.ts` names for its kind, and that name where
// there is none yet.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { addCommand } from '../../src/commands/add/command.ts';
import { openDefinition } from '../../src/commands/add/definition.ts';
import { addDocument } from '../../src/commands/add/document.ts';
import { addAction } from '../../src/commands/add/action.ts';
import { addPrompt } from '../../src/commands/add/prompt.ts';

/** A pack with no feature, and what else its `pack.ts` says */
function pack(more: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'add-command-'));
  const parts = ["id: 'memo-pack'", "name: 'Memos'", 'features: {}', ...Object.entries(more).map(([name, code]) => `${name}: ${code}`)];
  fs.writeFileSync(
    path.join(root, 'pack.ts'),
    `import { definePack } from '@apackdev/sdk/define';\n\nexport default definePack({\n${parts.map((part) => `  ${part},\n`).join('')}});\n`,
  );
  return root;
}
/** What `pack.ts` says under this name */
const namedIn = (root: string, name: string) => openDefinition(root, 'pack.ts').read([name])?.getText();
const read = (root: string, file: string) => fs.readFileSync(path.join(root, file), 'utf-8');

it('writes a command as a page, and names the folder of those in pack.ts', async () => {
  const root = pack();

  await addCommand(['standup', '--description', 'What I did: "all" of it', '--content', 'Write a standup about $ARGUMENTS'], root);

  expect(namedIn(root, 'documents')).toBe("'./src/content/pages'");
  const [front, text] = read(root, 'src/content/pages/standup.md').slice(4).split('---\n');
  expect(parse(front)).toEqual({ title: 'standup', type: 'command', description: 'What I did: "all" of it' });
  expect(text).toBe('\nWrite a standup about $ARGUMENTS\n');
});

it('writes into the folder of pages the pack already names, and under the page it is given', async () => {
  const root = pack({ documents: "'./src/handbook/'" });

  await addDocument(['getting-started', '--folder', 'guides', '--content', 'Install it.', '--tag', 'help'], root);

  expect(namedIn(root, 'documents')).toBe("'./src/handbook/'");
  expect(read(root, 'src/handbook/guides/getting-started.md')).toBe('---\ntitle: Getting Started\ntags: ["help"]\n---\n\nInstall it.\n');
});

it.each([
  ['a command', addCommand, 'Write here what is sent in place of the command'],
  ['a document', addDocument, 'What is in a folder named retro beside this file goes under it'],
])('says in %s what to write there, and leaves one that is there as it is', async (_what, scaffold, explained) => {
  const root = pack();
  await scaffold(['retro'], root);
  const written = read(root, 'src/content/pages/retro.md');
  expect(written).toContain(explained);

  await scaffold(['retro', '--content', 'Another'], root);

  expect(read(root, 'src/content/pages/retro.md')).toBe(written);
});

it('refuses a folder that is not a name', async () => {
  const root = pack();

  await expect(addCommand(['standup', '--folder', '../escaped'], root)).rejects.toThrow(/Folder name must be lowercase/);
});

// Each kind has its folder, and adding one kind says nothing of another's
it('keeps what the pack says of its other content', async () => {
  const root = pack({ content: "{ flows: './src/content/flows' }" });

  await addPrompt(['greet'], root);

  expect(namedIn(root, 'content')).toBe("{ flows: './src/content/flows', prompts: './src/content/prompts' }");
});

// A scaffolded file is only read when `pack.ts` names its folder
it.each([
  ['prompts', addPrompt, 'src/content/prompts/greet.ts'],
  ['actions', addAction, 'src/content/actions/memo-pack/greet.ts'],
])("names the folder of the pack's %s with the first file in it", async (key, scaffold, file) => {
  const root = pack();

  await scaffold(['greet'], root);

  expect(namedIn(root, 'content')).toBe(`{ ${key}: './src/content/${key}' }`);
  expect(read(root, file)).toContain("label: 'Greet'");
});

it('writes a prompt where the pack keeps them', async () => {
  const kept = "{ prompts: { path: './src/content/templates', onUserEdit: 'offer' } }";
  const root = pack({ content: kept });

  await addPrompt(['greet'], root);

  expect(namedIn(root, 'content')).toBe(kept);
  expect(read(root, 'src/content/templates/greet.ts')).toContain("label: 'Greet'");
});
