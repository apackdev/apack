// `apack pack add action` and `apack pack add prompt`: a script the pack ships, listed in `pack.ts`.
import { PACK_FILE } from '@apackdev/host/pack-format';
import { listPack } from '../../pack-build/index.ts';
import { renderTemplate } from '../../templates.ts';
import { openDefinition } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toCamelCase, toLabel, validateName, writeNew } from './write.ts';

const helpOf = (kind: string, what: string, example: string) =>
  `
Usage: apack pack add ${kind} <name> [options]

${what}

Options:
  --category <category>    What the list of scripts groups it under (default: pack id)

Example:
  apack pack add ${kind} ${example}
`.trim();

const ACTION_HELP = helpOf('action', 'Something a flow can do.', 'analyze-text --category analysis');
const PROMPT_HELP = helpOf('prompt', 'Text to ask a model, made from what it is given.', 'summarize-text --category writing');

export async function addAction(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(ACTION_HELP);
    return;
  }
  validateName(args[0], 'Action');
  addScript(root, args[0], renderTemplate('pack/src/scripts/action.ts', valuesOf(args, root)));
}

export async function addPrompt(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(PROMPT_HELP);
    return;
  }
  validateName(args[0], 'Prompt');
  addScript(root, args[0], renderTemplate('pack/src/scripts/prompt.ts', valuesOf(args, root)));
}

const valuesOf = (args: string[], root: string) => ({
  CAMEL: toCamelCase(args[0]),
  NAME: args[0],
  LABEL: toLabel(args[0]),
  CATEGORY: parseFlag(args, '--category') || listPack(root).id,
});

function addScript(root: string, name: string, text: string) {
  const file = `src/scripts/${name}.ts`;
  const pack = openDefinition(root, PACK_FILE);
  pack.append('scripts', toCamelCase(name));
  pack.import(toCamelCase(name), file);
  const created = writeNew(root, { [file]: text });
  pack.save();

  console.log(`\nCreated "${name}":`);
  logCreated(created);
  console.log(`  ~ ${PACK_FILE} (scripts)`);
}
