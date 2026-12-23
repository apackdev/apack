import * as path from 'node:path';
import { renderTemplate } from '../../templates.ts';
import { contentSourceDir, readManifest } from './manifest';
import { validateName, toLabel, writeIfNotExists, logCreated, hasFlag } from './write';

const HELP = `
Usage: apack pack add flow <name>

A flow is a trigger and the steps it runs, each one this pack declares, so it needs one of both first:
apack pack add step <type> --trigger, and apack pack add step <type>.

Example:
  apack pack add flow onboarding
`.trim();

export async function addFlow(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Flow');

  const manifest = readManifest(root);
  const steps = Object.entries(manifest.extensions?.steps ?? {});
  const track = steps.find(([, { trigger }]) => trigger)?.[1].trigger?.trackField;
  const step = steps.find(([, { trigger }]) => !trigger)?.[0];
  if (!track || !step) {
    const [missing, flag] = track ? ['step', ''] : ['trigger', ' --trigger'];
    throw new Error(
      `A flow is a trigger and the steps it runs, and this pack declares no ${missing}. Add one first: apack pack add step <type>${flag}`,
    );
  }

  const label = toLabel(name);
  const { dir, declared } = contentSourceDir(root, manifest, 'flows');
  const filePath = path.join(root, dir, `${name}.ts`);

  const created: string[] = [];
  if (writeIfNotExists(filePath, renderTemplate('pack/src/content/flows/flow.ts', { LABEL: label, TRACK: track, STEP: step }))) {
    created.push(filePath);
  }

  console.log(`\nCreated flow "${name}":`);
  logCreated(root, created);
  if (declared) console.log('  ~ apack.json (content.sources.flows)');
}
