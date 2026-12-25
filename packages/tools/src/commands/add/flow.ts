// `apack pack add flow`: a flow the pack ships, listed in `pack.ts`.
import { PACK_FILE } from '@apackdev/host/pack-format';
import { renderTemplate } from '../../templates.ts';
import { openDefinition } from './definition.ts';
import { hasFlag, logCreated, toCamelCase, toLabel, validateName, writeNew } from './write.ts';

const HELP = `
Usage: apack pack add flow <name>

A flow is what starts it and the steps it then takes. It is off until the user turns it on.

Example:
  apack pack add flow morning-note
`.trim();

export async function addFlow(args: string[], root: string) {
  if (hasFlag(args, '--help') || hasFlag(args, '-h')) {
    console.log(HELP);
    return;
  }

  const name = args[0];
  validateName(name, 'Flow');
  const file = `src/flows/${name}.ts`;
  const camel = `${toCamelCase(name)}Flow`;

  const pack = openDefinition(root, PACK_FILE);
  pack.append('flows', camel);
  pack.import(camel, file);
  const created = writeNew(root, {
    [file]: renderTemplate('pack/src/flows/flow.ts', { CAMEL: camel, NAME: name, LABEL: toLabel(name) }),
  });
  pack.save();

  console.log(`\nCreated flow "${name}":`);
  logCreated(created);
  console.log(`  ~ ${PACK_FILE} (flows)`);
}
