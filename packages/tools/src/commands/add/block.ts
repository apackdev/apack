// `apack pack add block`: a kind of block a chat message can hold, and the component that draws one. A block's `props` are
// the component's. One that asks (`--input`) is also given its `blockId`, and once its message is answered `disabled` and the
// `response`. It answers with `submit` or `cancel`.
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openFeature } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toLabel, validateName, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add block <type> [options]

Options:
  --input              A block that asks the user something, rather than one that shows something
  --feature <feature>  The feature it belongs to (default: the pack's first)

Example:
  apack pack add block rating
  apack pack add block color-picker --input
`.trim();

export async function addBlock(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const type = args[0];
  validateName(type, 'Block');
  const asks = hasFlag(args, '--input');
  const LABEL = toLabel(type);

  const feature = openFeature(root, parseFlag(args, '--feature'));
  feature.add(['blocks'], type, `{ ${asks ? "kind: 'input', " : ''}fe: './blocks/${type}.vue' }`);
  const created = writeNew(root, {
    [`src/features/${feature.id}/blocks/${type}.vue`]: asks
      ? renderTemplate('pack/src/features/feature/blocks/input.vue', { LABEL })
      : renderTemplate('pack/src/features/feature/blocks/display.vue', { LABEL }),
  });
  feature.save();

  console.log(`\nCreated block "${type}":`);
  logCreated(created);
  console.log(`  ~ ${feature.file} (blocks.${type})`);
  await regenerateAfterScaffold(root);
}
