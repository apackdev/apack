// `apack pack add feature`: a feature with a page, which stores something, shows it and can be asked to add to it. With
// `--system-only`, one that is a machine in the backend and nothing else.
import { FEATURE_ID_PATTERN } from '@apackdev/sdk/define';
import { PACK_FILE } from '@apackdev/host/pack-format';
import { regenerateAfterScaffold } from '../../build/codegen.ts';
import { ensureUnitTestSetup } from '../init.ts';
import { isFreeName, writeFeature } from './feature-files.ts';
import { hasFlag, logCreated, parseFlag } from './write.ts';

const HELP = `
Usage: apack pack add feature <name> --description <purpose> [options]

Options:
  --description <purpose>  What it is for, in a few words (required)
  --label <Label>          Its name in the menu (default: made from its own; not with --system-only)
  --icon <Icon>            A Lucide icon (default: Box; not with --system-only)
  --designation <role>     The part it plays for the app, which finds it by that rather than by name
  --system-only            A machine in the backend, with no page and nothing stored

Examples:
  apack pack add feature bookmarks --description "Save and organize bookmarks" --label "Bookmarks" --icon Bookmark
  apack pack add feature git --description "Git repository operations" --system-only
`.trim();

export async function addFeature(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const id = args[0];
  if (!id) throw new Error('Feature name is required');
  if (!FEATURE_ID_PATTERN.test(id)) {
    throw new Error(
      `Feature name "${id}" must start with a lowercase letter and contain only letters and digits (e.g. "notes" or "calendarEvents"): it is a name in the pack's code`,
    );
  }
  if (!isFreeName(id))
    throw new Error(`"${id}" is a word of the language, and a feature's name is one in the pack's code: call it something else`);
  const given = (flag: string): string | undefined => parseFlag(args, flag)?.trim() || undefined;
  const description = given('--description');
  if (!description) throw new Error('--description <purpose> is required and must not be blank');
  const systemOnly = hasFlag(args, '--system-only');
  if (systemOnly && (hasFlag(args, '--label') || hasFlag(args, '--icon'))) {
    throw new Error('--label and --icon cannot be used with --system-only, which has no page');
  }
  const designation = given('--designation');
  if (hasFlag(args, '--designation') && !designation) throw new Error('--designation <role> must not be blank');

  const created = writeFeature(root, { id, description, label: given('--label'), icon: given('--icon'), designation, systemOnly });
  ensureUnitTestSetup(root);

  console.log(`\nCreated feature "${id}":`);
  logCreated(created);
  console.log(`  ~ ${PACK_FILE} (features.${id})`);
  await regenerateAfterScaffold(root);
}
