import { PACK_FILE } from '@apackdev/pack-format';
import { listPack } from '@apackdev/pack-build';
import { renderTemplate } from '../../templates.ts';
import { contentFolder } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toLabel, validateName, writeNew } from './write';

const HELP = `
Usage: apack pack add action <name> [options]

Options:
  --category <category>    Action category (default: pack id)

Example:
  apack pack add action analyze-text --category analysis
`.trim();

export async function addAction(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Action');
  const category = parseFlag(args, '--category') || listPack(root).id;

  const { folder, added } = contentFolder(root, 'actions');
  const created = writeNew(root, {
    [`${folder}/${category}/${name}.ts`]: renderTemplate('pack/src/content/actions/action.ts', {
      LABEL: toLabel(name),
      CATEGORY: category,
    }),
  });

  console.log(`\nCreated action "${name}":`);
  logCreated(created);
  if (added) console.log(`  ~ ${PACK_FILE} (content.actions)`);
}
