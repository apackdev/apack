// Scaffolds a slash command of the chat, which is a page the pack ships
import { hasFlag, parseFlag, validateName } from './write.ts';
import { writePageFile } from './page-file.ts';

const HELP = `
Usage: apack pack add command <name> [options]

Options:
  --description <text>   What it does, which the chat shows beside its name
  --content <text>       What is sent in its place. $ARGUMENTS is what was typed after the name
  --folder <name>        The page to put it under, which is made if there is none

Example:
  apack pack add command standup --description "What I did" --content 'Write a standup about $ARGUMENTS'
`.trim();

export async function addCommand(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Command');

  const description = parseFlag(args, '--description');
  const wrote = writePageFile(root, name, {
    folder: parseFlag(args, '--folder'),
    front: [`title: ${name}`, 'type: command', ...(description === undefined ? [] : [`description: ${JSON.stringify(description)}`])],
    text: parseFlag(args, '--content') || 'Write here what is sent in place of the command. $ARGUMENTS is what was typed after its name.',
  });
  if (wrote) console.log(`\nCreated command "/${name}".`);
}
