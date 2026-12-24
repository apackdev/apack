import { findPackRoot } from '../utils.ts';
import { refuseUndeclaredArgs, type CommandArgs } from '../command-args.ts';

/** Each entity's scaffold, and what it takes beside the name of the thing being added */
const ENTITIES: Record<string, CommandArgs & { load: () => Promise<(args: string[], root: string) => Promise<void>> }> = {
  'feature': {
    flags: ['--system-only'],
    values: ['--description', '--label', '--icon', '--designation'],
    load: async () => (await import('./add/feature.ts')).addFeature,
  },
  'step': { values: ['--feature'], load: async () => (await import('./add/step.ts')).addStep },
  'artifact': { values: ['--icon', '--feature'], load: async () => (await import('./add/artifact.ts')).addArtifact },
  'block': { flags: ['--input'], values: ['--feature'], load: async () => (await import('./add/block.ts')).addBlock },
  'action': { values: ['--category'], load: async () => (await import('./add/script.ts')).addAction },
  'prompt': { values: ['--category'], load: async () => (await import('./add/script.ts')).addPrompt },
  'flow': { load: async () => (await import('./add/flow.ts')).addFlow },
  'command': { values: ['--description', '--content', '--folder'], load: async () => (await import('./add/command.ts')).addCommand },
  'document': { values: ['--content', '--folder', '--tag'], load: async () => (await import('./add/document.ts')).addDocument },
  'service': { values: ['--feature'], load: async () => (await import('./add/service.ts')).addService },
  'migration': { flags: ['--app'], values: ['--version'], load: async () => (await import('./add/migration.ts')).addMigration },
};

const USAGE = `
Usage: apack pack add <entity> <name> [options]

Entities:
  feature <name>     A feature: a page and what is behind it, or with --system-only a machine alone
  step <type>        A kind of step flows can have, which runs the pack's own code
  artifact <type>    A kind of artifact, and what shows it
  block <type>       A kind of block in chat messages
  action <name>      Something a flow can do, which the user can read and change
  prompt <name>      Text to ask a model, which the user can read and change
  flow <name>        What happens on its own: when it starts, and the steps it takes
  command <name>     A slash command of the chat
  document <name>    A page
  service <name>     Functions the user's scripts can call
  migration          A change to stored data that comes with a version

Options vary by entity. Run "apack pack add <entity> --help" for details.
`.trim();

export async function add(args: string[]) {
  const entity = args[0];

  if (!entity || entity === '--help' || entity === '-h') {
    console.log(USAGE);
    return;
  }

  const scaffold = ENTITIES[entity];
  if (!scaffold) {
    console.error(`Unknown entity: ${entity}`);
    console.log(USAGE);
    process.exit(1);
  }

  const rest = args.slice(1);
  // An entity's help reads no pack, so it answers outside one
  const help = rest.includes('--help') || rest.includes('-h');
  if (!help) refuseUndeclaredArgs(rest, { ...scaffold, words: 1 }, `apack pack add ${entity}`);
  const root = help ? process.cwd() : findPackRoot(process.cwd());
  await (
    await scaffold.load()
  )(rest, root);
}
