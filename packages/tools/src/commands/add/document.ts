// Scaffolds a page the pack ships
import { hasFlag, parseFlag, toLabel, validateName } from './write.ts';
import { writePageFile } from './page-file.ts';

const HELP = `
Usage: apack pack add document <name> [options]

Options:
  --content <text>    What it says, in Markdown
  --folder <name>     The page to put it under, which is made if there is none
  --tag <tag>         A tag for it

Example:
  apack pack add document getting-started --folder guides --content "Install the pack, then open Threads."
`.trim();

export async function addDocument(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Document');

  const tag = parseFlag(args, '--tag');
  const wrote = writePageFile(root, name, {
    folder: parseFlag(args, '--folder'),
    front: [`title: ${toLabel(name)}`, ...(tag === undefined ? [] : [`tags: ${JSON.stringify([tag])}`])],
    text:
      parseFlag(args, '--content') || `Write the page here, in Markdown. What is in a folder named ${name} beside this file goes under it.`,
  });
  if (wrote) console.log(`\nCreated document "${toLabel(name)}".`);
}
