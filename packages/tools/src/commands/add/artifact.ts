// `apack pack add artifact`: a kind of artifact, and the component the threads show one with.
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { renderTemplate } from '../../templates.ts';
import { openFeature, quoted } from './definition.ts';
import { hasFlag, logCreated, parseFlag, validateName, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add artifact <type> [options]

Options:
  --icon <Icon>        A Lucide icon (default: FileText)
  --feature <feature>  The feature it belongs to (default: the pack's first)

Example:
  apack pack add artifact chart --icon BarChart3
`.trim();

export async function addArtifact(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const type = args[0];
  validateName(type, 'Artifact');
  const icon = parseFlag(args, '--icon') || 'FileText';

  const feature = openFeature(root, parseFlag(args, '--feature'));
  feature.add(['artifacts'], type, `{ icon: ${quoted(icon)}, fe: './artifacts/${type}.vue' }`);
  const created = writeNew(root, {
    [`src/features/${feature.id}/artifacts/${type}.vue`]: renderTemplate('pack/src/features/feature/artifacts/artifact.vue', {
      ICON: icon,
    }),
  });
  feature.save();

  console.log(`\nCreated artifact viewer "${type}":`);
  logCreated(created);
  console.log(`  ~ ${feature.file} (artifacts.${type})`);
  await regenerateAfterScaffold(root);
}
