// `apack pack add step`: a kind of step flows can have, or with `--trigger` a kind of thing that starts one.
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openFeature } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toCamelCase, toLabel, validateName, writeNew } from './write';

const HELP = `
Usage: apack pack add step <type> [options]

Options:
  --trigger            Something that starts a flow, rather than a step of one
  --feature <feature>  The feature it belongs to (default: the pack's first)

Example:
  apack pack add step my-step
  apack pack add step my-trigger --trigger
`.trim();

export async function addStep(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const type = args[0];
  validateName(type, 'Step');
  const camel = toCamelCase(type);
  const values = { CAMEL: camel, TYPE: type, LABEL: toLabel(type) };

  const feature = openFeature(root, parseFlag(args, '--feature'));
  const folder = `src/features/${feature.id}/steps/${type}`;
  feature.add(['steps'], type, `${camel}Step`);
  feature.import(`${camel}Step`, `${folder}/step.ts`);
  const created = writeNew(root, {
    [`${folder}/step.ts`]: hasFlag(args, '--trigger')
      ? renderTemplate('pack/src/features/feature/steps/step/trigger.ts', values)
      : renderTemplate('pack/src/features/feature/steps/step/step.ts', values),
    // The flow editor draws it with the `node` and what the app has for it to choose from (`resources`)
    [`${folder}/form.vue`]: renderTemplate('pack/src/features/feature/steps/step/form.vue', { LABEL: toLabel(type) }),
  });
  feature.save();

  console.log(`\nCreated step "${type}":`);
  logCreated(created);
  console.log(`  ~ ${feature.file} (steps.${type})`);
  await regenerateAfterScaffold(root);
}
