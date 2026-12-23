import { PACK_FILE } from '@apackdev/pack-format';
import { renderTemplate } from '../../templates.ts';
import { contentFolder } from './definition.ts';
import { hasFlag, logCreated, toLabel, validateName, writeNew } from './write';

const HELP = `
Usage: apack pack add prompt <name>

Example:
  apack pack add prompt summarize-text
`.trim();

export async function addPrompt(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Prompt');

  const { folder, added } = contentFolder(root, 'prompts');
  const created = writeNew(root, {
    [`${folder}/${name}.ts`]: renderTemplate('pack/src/content/prompts/prompt.ts', { LABEL: toLabel(name) }),
  });

  console.log(`\nCreated prompt "${name}":`);
  logCreated(created);
  if (added) console.log(`  ~ ${PACK_FILE} (content.prompts)`);
}
