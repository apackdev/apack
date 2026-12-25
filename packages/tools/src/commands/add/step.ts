// `apack pack add step`: a kind of step that flows can have, which runs the pack's own code.
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openFeature } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toCamelCase, toLabel, validateName, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add step <type> [options]

Options:
  --feature <feature>  The feature it belongs to (default: the pack's first)

Example:
  apack pack add step my-step
`.trim();

export async function addStep(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const type = args[0];
  validateName(type, 'Step');
  const camel = toCamelCase(type);

  const feature = openFeature(root, parseFlag(args, '--feature'));
  const file = `src/features/${feature.id}/steps/${type}.ts`;
  feature.add(['steps'], type, `${camel}Step`);
  feature.import(`${camel}Step`, file);
  const created = writeNew(root, {
    [file]: renderTemplate('pack/src/features/feature/steps/step.ts', { CAMEL: camel, LABEL: toLabel(type) }),
  });
  feature.save();

  console.log(`\nCreated step "${type}":`);
  logCreated(created);
  console.log(`  ~ ${feature.file} (steps.${type})`);
  await regenerateAfterScaffold(root);
}
