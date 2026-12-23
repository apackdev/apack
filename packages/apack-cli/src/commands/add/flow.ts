import { PACK_FILE } from '@apackdev/pack-format';
import { holdPackBuildLock } from '../../build/build-lock.ts';
import { readPackDefinition } from '../../build/pack-definition.ts';
import { renderTemplate } from '../../templates.ts';
import { contentFolder } from './definition.ts';
import { hasFlag, logCreated, toLabel, validateName, writeNew } from './write';

const HELP = `
Usage: apack pack add flow <name>

A flow is a trigger and the steps it runs, each one this pack defines, so it needs one of both first:
apack pack add step <type> --trigger, and apack pack add step <type>.

Example:
  apack pack add flow onboarding
`.trim();

/** What the pack's features list as steps, triggers among them */
async function stepsOf(root: string) {
  using _lock = await holdPackBuildLock(root, {
    what: 'apack pack add flow',
    onWait: (holder) => console.log(`Waiting for ${holder} to finish...`),
  });
  return Object.entries((await readPackDefinition(root)).manifest.extensions?.steps ?? {});
}

export async function addFlow(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Flow');

  const steps = await stepsOf(root);
  const track = steps.find(([, { trigger }]) => trigger)?.[1].trigger?.trackField;
  const step = steps.find(([, { trigger }]) => !trigger)?.[0];
  if (!track || !step) {
    const [missing, flag] = track ? ['step', ''] : ['trigger', ' --trigger'];
    throw new Error(
      `A flow is a trigger and the steps it runs, and this pack defines no ${missing}. Add one first: apack pack add step <type>${flag}`,
    );
  }

  const { folder, added } = contentFolder(root, 'flows');
  const created = writeNew(root, {
    [`${folder}/${name}.ts`]: renderTemplate('pack/src/content/flows/flow.ts', { LABEL: toLabel(name), TRACK: track, STEP: step }),
  });

  console.log(`\nCreated flow "${name}":`);
  logCreated(created);
  if (added) console.log(`  ~ ${PACK_FILE} (content.flows)`);
}
