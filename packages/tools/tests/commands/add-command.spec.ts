// What `apack pack add` writes of what a pack ships beside its features: a page in the folder `pack.ts` names, and scripts
// and flows, which are code that `pack.ts` lists.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { parse } from 'yaml';
import { addCommand } from '../../src/commands/add/command.ts';
import { openDefinition } from '../../src/commands/add/definition.ts';
import { addDocument } from '../../src/commands/add/document.ts';
import { addAction, addPrompt } from '../../src/commands/add/script.ts';
import { addFlow } from '../../src/commands/add/flow.ts';

/** A pack with no feature, and what else its `pack.ts` says */
function pack(more: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'add-command-'));
  onTestFinished(() => fs.rmSync(root, { recursive: true, force: true }));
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
