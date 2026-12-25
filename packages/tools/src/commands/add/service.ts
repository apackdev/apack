// `apack pack add service`: functions of a feature that the user's own scripts can call.
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openFeature } from './definition.ts';
import { hasFlag, logCreated, parseFlag, toCamelCase, validateName, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add service <name> [options]

Options:
  --feature <feature>  The feature it belongs to (default: the pack's first)

Example:
  apack pack add service cache
  apack pack add service bookmarks --feature bookmarks
`.trim();

export async function addService(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Service');
  const camel = toCamelCase(name);

  const feature = openFeature(root, parseFlag(args, '--feature'));
  const file = `src/features/${feature.id}/be/services/${name}.ts`;
  feature.add(['services'], camel, `${camel}Service`);
  feature.import(`${camel}Service`, file);
  const created = writeNew(root, { [file]: renderTemplate('pack/src/features/feature/be/services/service.ts', { CAMEL: camel }) });
  feature.save();

  console.log(`\nCreated service "${camel}" of ${feature.id}, for scripts services.${camel}:`);
  logCreated(created);
  console.log(`  ~ ${feature.file} (services.${camel})`);
  await regenerateAfterScaffold(root);
}
